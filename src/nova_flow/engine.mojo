"""Nova Flow workflow execution engine.

Runs a workflow graph (nodes + edges) as a DAG: topological ordering,
edge-condition gating, per-node execution (``llm`` / ``http`` /
``condition`` / ``transform``), step persistence to PostgreSQL, and
optional live SSE progress events.

Node outputs are addressable by their id — ``{{n1.output.field}}`` —
and the run input via ``{{input.field}}``.  An ``llm`` node with
``NOVA_FLOW_ECHO=1`` replies deterministically without a network
(for tests / offline demos).
"""

from std.collections import Dict, List, Optional
from std.os import getenv
from std.python import Python, PythonObject

from flare.http.client import HttpClient
from flare.http.request import Method, Request

from nova.http.sse import SseChannel, SseEvent
from nova.llm import OpenAICompatProvider
from nova.llm.types import ChatRequest, Message

from nova_flow.db import (
    PgConn,
    exec as db_exec,
    is_none,
    json_dumps,
    py_bool,
    py_str,
    query_one,
)


# ── Python helpers (template substitution + condition evaluation) ─────


def _py_tools() raises -> PythonObject:
    """Cached Python namespace with ``substitute`` / ``eval_condition``."""
    var sys = Python.import_module("sys")
    var key = PythonObject("nova_flow_py_tools_v1")
    var has = Python.evaluate("lambda m, k: k in m")
    if Int(py=Python.int(has(sys.modules, key))) == 1:
        return sys.modules[key]

    var code = PythonObject(
        """
import re, json

def _resolve(path, inputs, outputs):
    parts = path.strip().split('.')
    if not parts or parts[0] == '':
        return None
    if parts[0] == 'input':
        cur = inputs
        parts = parts[1:]
    elif parts[0] in outputs:
        cur = outputs[parts[0]]
        parts = parts[1:]
    else:
        return None
    for p in parts:
        if isinstance(cur, dict) and p in cur:
            cur = cur[p]
        else:
            return None
    return cur

def substitute(text, inputs, outputs):
    if not isinstance(text, str):
        return text
    def repl(m):
        val = _resolve(m.group(1), inputs, outputs)
        if val is None:
            return m.group(0)
        if isinstance(val, str):
            return val
        return json.dumps(val, ensure_ascii=False)
    return re.sub(r'\\{\\{\\s*([^}]+?)\\s*\\}\\}', repl, text)

def _truthy(v):
    if v is None:
        return False
    if isinstance(v, str):
        return v.strip().lower() not in ('', 'false', 'no', '0')
    return bool(v)

def eval_condition(expr, inputs, outputs):
    text = str(expr).strip()
    if text == 'true':
        return True
    if text == 'false':
        return False
    m = re.fullmatch(r'\\{\\{\\s*([^}]+?)\\s*\\}\\}', text)
    if m:
        return _truthy(_resolve(m.group(1), inputs, outputs))
    m = re.fullmatch(
        r'\\{\\{\\s*([^}]+?)\\s*\\}\\}\\s*(contains|equals|ne|gt|gte|lt|lte|startswith|endswith)\\s*((?:\\"[^\\"]*\\")|(?:\\'[^\\']*\\')|\\S+)',
        text, re.IGNORECASE)
    if m:
        val = _resolve(m.group(1), inputs, outputs)
        op = m.group(2).lower()
        lit = m.group(3).strip('"\\'')
        if val is None:
            return False
        if op == 'contains':
            return lit in str(val)
        if op == 'equals':
            return str(val) == lit
        if op == 'ne':
            return str(val) != lit
        if op in ('gt', 'gte', 'lt', 'lte'):
            try:
                a, b = float(val), float(lit)
            except (TypeError, ValueError):
                return False
            if op == 'gt':
                return a > b
            if op == 'gte':
                return a >= b
            if op == 'lt':
                return a < b
            return a <= b
        if op == 'startswith':
            return str(val).startswith(lit)
        if op == 'endswith':
            return str(val).endswith(lit)
        return False
    return _truthy(text)
"""
    )
    var exec_fn = Python.evaluate("lambda code, ns: exec(code, ns)")
    var ns = Python.dict()
    _ = exec_fn(code, ns)
    var setitem = Python.evaluate("lambda m, k, v: m.__setitem__(k, v)")
    _ = setitem(sys.modules, key, ns)
    return ns


def _substitute(
    text: String, run_input: PythonObject, outputs: PythonObject
) raises -> String:
    """Resolve ``{{path}}`` placeholders against the run input + node outputs."""
    var tools = _py_tools()
    return String(tools["substitute"](PythonObject(text), run_input, outputs))


def _eval_condition(
    expr: String, run_input: PythonObject, outputs: PythonObject
) raises -> Bool:
    """Evaluate a workflow condition expression against context."""
    var tools = _py_tools()
    return py_bool(tools["eval_condition"](PythonObject(expr), run_input, outputs))


# ── bytes helper ──────────────────────────────────────────────────────


def _str_to_bytes(s: String) -> List[UInt8]:
    """Copy a String into bytes (byte-exact, UTF-8-safe)."""
    var bytes = List[UInt8](capacity=s.byte_length())
    var p = s.unsafe_ptr()
    for i in range(s.byte_length()):
        bytes.append(p[unsafe_offset=i])
    return bytes^


# ── SSE emission ──────────────────────────────────────────────────────


def _emit(mut ch: SseChannel, payload: String):
    """Push an SSE event onto the channel."""
    ch.push(SseEvent.message(payload))


def _emit_json(mut ch: SseChannel, obj: PythonObject) raises:
    _emit(ch, json_dumps(obj))


def _params(items: List[PythonObject]) raises -> PythonObject:
    """Build a psycopg2 parameter list from Mojo values."""
    var plist = Python.list()
    for i in range(len(items)):
        _ = plist.append(items[i])
    return plist


def _now_ms() raises -> Int:
    """Wall-clock milliseconds via Python ``time.time()``."""
    var tm = Python.import_module("time")
    return Int(py=Python.int(tm.time() * 1000.0))


# ── provider resolution ───────────────────────────────────────────────


def _resolve_provider(
    mut driver: PgConn, provider_id: Optional[Int]
) raises -> Optional[PythonObject]:
    """Load an ``llm_providers`` row by id, else the default, else ``None``."""
    if provider_id:
        var row = query_one(
            driver,
            "SELECT * FROM llm_providers WHERE id = %s AND enabled = TRUE",
            _params([PythonObject(provider_id.value())]),
        )
        if row:
            return row
    var row_default = query_one(
        driver,
        "SELECT * FROM llm_providers WHERE is_default = TRUE AND enabled = TRUE ORDER BY id LIMIT 1",
        _params([]),
    )
    if row_default:
        return row_default
    return None


# ── node executors ────────────────────────────────────────────────────


def _exec_llm(
    mut driver: PgConn,
    config: PythonObject,
    run_input: PythonObject,
    outputs: PythonObject,
    echo: Bool,
) raises -> PythonObject:
    """Execute an ``llm`` node via a configured OpenAI-compatible provider.

    With ``echo=True`` returns a deterministic reply (no network).
    """
    var prompt = _substitute(
        py_str(config.get("prompt", PythonObject(""))), run_input, outputs
    )
    var system = ""
    var sys_opt = config.get("system", PythonObject())
    if not is_none(sys_opt):
        system = _substitute(py_str(sys_opt), run_input, outputs)
    var model = py_str(config.get("model", PythonObject("")))

    # Provider: explicit id > default row > env fallback.
    var pid_opt: Optional[Int] = Optional[Int]()
    var pv_id = config.get("provider_id", PythonObject())
    if not is_none(pv_id):
        pid_opt = Optional[Int](Int(py=Python.int(pv_id)))
    var provider = _resolve_provider(driver, pid_opt)

    var base_url = "https://api.openai.com/v1"
    var api_key = ""
    var env_var = "OPENAI_API_KEY"
    var default_model = "gpt-4o"
    var timeout_ms = 60_000

    if provider:
        var prow = provider.value()
        base_url = py_str(prow.get("base_url", PythonObject(base_url)))
        api_key = py_str(prow.get("api_key", PythonObject("")))
        env_var = py_str(prow.get("env_var", PythonObject("OPENAI_API_KEY")))
        default_model = py_str(prow.get("default_model", PythonObject("gpt-4o")))
    if model == "":
        model = default_model

    var out = Python.dict()
    if echo:
        out["text"] = PythonObject("echo:" + prompt + " (model=" + model + ", echo mode)")
        out["model"] = PythonObject(model)
        out["echo"] = PythonObject(True)
        return out

    var temp = Float64(py=config.get("temperature", PythonObject(0.7)))
    var max_tokens = Int(py=Python.int(config.get("max_tokens", PythonObject(2048))))

    var msgs = List[Message]()
    if system != "":
        msgs.append(Message(role="system", content=system))
    msgs.append(Message(role="user", content=prompt))

    var req = ChatRequest(
        model=model,
        messages=msgs,
        temperature=temp,
        max_tokens=max_tokens,
        stream=False,
    )
    var p = OpenAICompatProvider(
        api_key=api_key,
        base_url=base_url,
        default_model=model,
        timeout_ms=timeout_ms,
        env_var=env_var,
    )
    var resp = p.chat(req)
    out["text"] = PythonObject(resp.content)
    out["model"] = PythonObject(resp.model)
    out["prompt_tokens"] = PythonObject(resp.prompt_tokens)
    out["completion_tokens"] = PythonObject(resp.completion_tokens)
    return out


def _exec_http(
    config: PythonObject, run_input: PythonObject, outputs: PythonObject
) raises -> PythonObject:
    """Execute an ``http`` node with flare HttpClient (absolute URL)."""
    var url = _substitute(
        py_str(config.get("url", PythonObject(""))), run_input, outputs
    )
    var method = py_str(config.get("method", PythonObject("GET"))).upper()
    var timeout_ms = Int(py=Python.int(config.get("timeout_ms", PythonObject(15_000))))

    var req = Request(method=Method.GET, url=url)
    if method == "POST":
        req = Request(method=Method.POST, url=url)
    elif method == "PUT":
        req = Request(method=Method.PUT, url=url)
    elif method == "DELETE":
        req = Request(method=Method.DELETE, url=url)
    elif method == "PATCH":
        req = Request(method=Method.PATCH, url=url)

    var hdrs = config.get("headers", PythonObject())
    var has_ct = False
    if not is_none(hdrs) and py_bool(
        Python.evaluate("lambda h: int(isinstance(h, dict))")(hdrs)
    ):
        var keys = Python.evaluate("lambda h: list(h.keys())")(hdrs)
        var keys_len = Int(py=Python.int(Python.evaluate("lambda k: len(k)")(keys)))
        for i in range(keys_len):
            var k = py_str(keys[PythonObject(i)])
            var v = _substitute(py_str(hdrs[PythonObject(k)]), run_input, outputs)
            req.headers.set(k, v)
            if k.lower() == "content-type":
                has_ct = True
    if not has_ct:
        req.headers.set("Content-Type", "application/json")

    var body_opt = config.get("body", PythonObject())
    if not is_none(body_opt):
        var body = _substitute(py_str(body_opt), run_input, outputs)
        req.body = _str_to_bytes(body)

    var client = HttpClient(base_url="", timeout_ms=timeout_ms)
    var resp = client.send(req)
    var out = Python.dict()
    out["status"] = PythonObject(resp.status)
    var text = resp.text()
    out["text"] = PythonObject(text)
    out["json"] = Python.evaluate("lambda: None")()
    try:
        var parsed = Python.evaluate("lambda t: __import__('json').loads(t)")(
            PythonObject(text)
        )
        out["json"] = parsed
    except:
        pass
    return out


def _exec_condition(
    config: PythonObject, run_input: PythonObject, outputs: PythonObject
) raises -> PythonObject:
    """Execute a ``condition`` node; output carries ``result`` bool."""
    var expr = _substitute(
        py_str(config.get("expr", PythonObject("true"))), run_input, outputs
    )
    var result = _eval_condition(expr, run_input, outputs)
    var out = Python.dict()
    out["result"] = PythonObject(result)
    out["expr"] = PythonObject(expr)
    return out


def _exec_transform(
    config: PythonObject, run_input: PythonObject, outputs: PythonObject
) raises -> PythonObject:
    """Execute a ``transform`` node: substitute ``template``, optionally parse JSON."""
    var template = _substitute(
        py_str(config.get("template", PythonObject(""))), run_input, outputs
    )
    var out = Python.dict()
    var mode = py_str(config.get("mode", PythonObject("text"))).lower()
    if mode == "json":
        try:
            var parsed = Python.evaluate("lambda t: __import__('json').loads(t)")(
                PythonObject(template)
            )
            out["value"] = parsed
        except:
            out["text"] = PythonObject(template)
            out["parse_error"] = PythonObject(True)
    else:
        out["text"] = PythonObject(template)
    return out


def _run_node(
    mut driver: PgConn,
    node: PythonObject,
    run_input: PythonObject,
    outputs: PythonObject,
    echo: Bool,
) raises -> PythonObject:
    """Dispatch one node to its type executor; returns the output dict."""
    var ntype = py_str(node.get("type", PythonObject("transform")))
    var config = node.get("config", PythonObject())
    if is_none(config) or not py_bool(
        Python.evaluate("lambda c: int(isinstance(c, dict))")(config)
    ):
        config = Python.dict()
    if ntype == "llm":
        return _exec_llm(driver, config, run_input, outputs, echo)
    if ntype == "http":
        return _exec_http(config, run_input, outputs)
    if ntype == "condition":
        return _exec_condition(config, run_input, outputs)
    if ntype == "transform":
        return _exec_transform(config, run_input, outputs)
    raise Error("unknown node type: " + ntype)


# ── graph helpers ─────────────────────────────────────────────────────


def _topo_order(nodes: PythonObject, edges: PythonObject) raises -> List[Int]:
    """Return node indexes in dependency (topological) order.

    Raises when the graph contains a cycle.
    """
    var n = Int(py=Python.int(Python.evaluate("lambda l: len(l)")(nodes)))
    var idx = Dict[String, Int]()
    for i in range(n):
        idx[py_str(nodes[PythonObject(i)].get("id", PythonObject("n" + String(i))))] = i

    var indeg = List[Int]()
    var adj = List[List[Int]]()
    for _ in range(n):
        indeg.append(0)
        adj.append(List[Int]())

    var edge_len = Int(py=Python.int(Python.evaluate("lambda l: len(l)")(edges)))
    for e in range(edge_len):
        var edge = edges[PythonObject(e)]
        var frm = py_str(edge.get("from", PythonObject("")))
        var to = py_str(edge.get("to", PythonObject("")))
        if not idx.__contains__(frm) or not idx.__contains__(to):
            continue
        var fi = idx[frm]
        var ti = idx[to]
        adj[fi].append(ti)
        indeg[ti] = indeg[ti] + 1

    var order = List[Int]()
    var queue = List[Int]()
    for i in range(n):
        if indeg[i] == 0:
            queue.append(i)

    var head = 0
    while head < len(queue):
        var cur = queue[head]
        head += 1
        order.append(cur)
        for j in range(len(adj[cur])):
            var nxt = adj[cur][j]
            indeg[nxt] = indeg[nxt] - 1
            if indeg[nxt] == 0:
                queue.append(nxt)

    if len(order) != n:
        raise Error("workflow graph contains a cycle")
    return order^


def _edge_pass(
    edge: PythonObject, outputs: PythonObject, statuses: PythonObject
) raises -> Bool:
    """An edge passes when its source succeeded and any condition matches."""
    var frm = py_str(edge.get("from", PythonObject("")))
    var cond = py_str(edge.get("condition", PythonObject("")))
    if py_str(statuses[PythonObject(frm)]) != "success":
        return False
    if cond == "":
        return True
    var src_out = outputs[PythonObject(frm)]
    var result = src_out.get("result", PythonObject())
    if is_none(result):
        return False
    return py_str(result).lower() == cond.lower()


# ── main executor ─────────────────────────────────────────────────────


def execute_run(
    mut driver: PgConn,
    run_id: Int,
    graph: PythonObject,
    run_input: PythonObject,
    stream: Bool,
    mut ch: SseChannel,
) raises -> PythonObject:
    """Execute a workflow graph and persist every step.

    Returns the final output dict::

        {"status": "success" | "failed", "output": {...}, "steps": n}

    When *stream* is true, progress events are pushed to *ch*:
    ``run_started``, ``step_start``, ``step_done``, ``run_finished``.
    """
    var echo = getenv("NOVA_FLOW_ECHO", "") == "1"
    var nodes = graph.get("nodes", Python.list())
    var edges = graph.get("edges", Python.list())

    var final_out = Python.dict()
    final_out["status"] = PythonObject("success")
    final_out["output"] = Python.dict()
    final_out["steps"] = PythonObject(0)

    var n = Int(py=Python.int(Python.evaluate("lambda l: len(l)")(nodes)))
    if n == 0:
        db_exec(
            driver,
            "UPDATE workflow_runs SET status='success', output=%s::jsonb, finished_at=now() WHERE id=%s",
            _params([json_dumps(final_out), PythonObject(run_id)]),
        )
        return final_out

    db_exec(
        driver,
        "UPDATE workflow_runs SET status='running', started_at=now() WHERE id=%s",
        _params([PythonObject(run_id)]),
    )

    var order = _topo_order(nodes, edges)

    var outputs = Python.dict()
    var statuses = Python.dict()

    # node id -> incoming edges (Python dict of lists)
    var incoming = Python.dict()
    var edge_len = Int(py=Python.int(Python.evaluate("lambda l: len(l)")(edges)))
    var append_edge = Python.evaluate("lambda l, x: l.append(x)")
    for e in range(edge_len):
        var edge = edges[PythonObject(e)]
        var to = py_str(edge.get("to", PythonObject("")))
        var lst = incoming.get(PythonObject(to), Python.list())
        _ = append_edge(lst, edge)
        incoming[PythonObject(to)] = lst

    var started = Python.dict()
    started["type"] = PythonObject("run_started")
    started["run_id"] = PythonObject(run_id)
    started["node_count"] = PythonObject(
        Int(py=Python.int(Python.evaluate("lambda l: len(l)")(nodes)))
    )
    if stream:
        _emit_json(ch, started)

    var run_failed = False
    var run_error = ""

    for oi in range(len(order)):
        var node_idx = order[oi]
        var node = nodes[PythonObject(node_idx)]
        var node_id = py_str(node.get("id", PythonObject("n" + String(node_idx))))
        var node_name = py_str(node.get("name", PythonObject(node_id)))
        var node_type = py_str(node.get("type", PythonObject("transform")))

        var step_start = Python.dict()
        step_start["type"] = PythonObject("step_start")
        step_start["run_id"] = PythonObject(run_id)
        step_start["node_id"] = PythonObject(node_id)
        step_start["node_name"] = PythonObject(node_name)
        step_start["node_type"] = PythonObject(node_type)
        if stream:
            _emit_json(ch, step_start)

        # gate: all incoming edges must pass
        var skipped = False
        var inc = incoming.get(PythonObject(node_id), Python.evaluate("lambda: None")())
        if not is_none(inc):
            var inc_len = Int(py=Python.int(Python.evaluate("lambda l: len(l)")(inc)))
            for ie in range(inc_len):
                if not _edge_pass(inc[PythonObject(ie)], outputs, statuses):
                    skipped = True
                    break

        if skipped:
            statuses[PythonObject(node_id)] = PythonObject("skipped")
            db_exec(
                driver,
                "INSERT INTO run_steps (run_id, node_id, node_name, node_type, status, started_at, finished_at) "
                "VALUES (%s, %s, %s, %s, 'skipped', now(), now())",
                _params(
                    [
                        PythonObject(run_id),
                        PythonObject(node_id),
                        PythonObject(node_name),
                        PythonObject(node_type),
                    ]
                ),
            )
            var skip_done = Python.dict()
            skip_done["type"] = PythonObject("step_done")
            skip_done["run_id"] = PythonObject(run_id)
            skip_done["node_id"] = PythonObject(node_id)
            skip_done["status"] = PythonObject("skipped")
            skip_done["output"] = Python.evaluate("lambda: None")()
            skip_done["latency_ms"] = PythonObject(0)
            if stream:
                _emit_json(ch, skip_done)
            continue

        # execute
        var config = node.get("config", PythonObject())
        var input_snapshot = Python.evaluate(
            "lambda c: dict(c) if isinstance(c, dict) else {}"
        )(config)
        var t0 = _now_ms()
        var step_output = Python.dict()
        var step_status = "success"
        var step_error = ""

        try:
            var res = _run_node(driver, node, run_input, outputs, echo)
            step_output = res
            outputs[PythonObject(node_id)] = res
            statuses[PythonObject(node_id)] = PythonObject("success")
        except e:
            step_status = "failed"
            step_error = String(e)
            run_failed = True
            run_error = step_error
            statuses[PythonObject(node_id)] = PythonObject("failed")

        var latency_ms = _now_ms() - t0

        if step_status == "success":
            db_exec(
                driver,
                "INSERT INTO run_steps (run_id, node_id, node_name, node_type, status, input, output, latency_ms, started_at, finished_at) "
                "VALUES (%s, %s, %s, %s, 'success', %s::jsonb, %s::jsonb, %s, now(), now())",
                _params(
                    [
                        PythonObject(run_id),
                        PythonObject(node_id),
                        PythonObject(node_name),
                        PythonObject(node_type),
                        json_dumps(input_snapshot),
                        json_dumps(step_output),
                        PythonObject(latency_ms),
                    ]
                ),
            )
        else:
            db_exec(
                driver,
                "INSERT INTO run_steps (run_id, node_id, node_name, node_type, status, input, error, latency_ms, started_at, finished_at) "
                "VALUES (%s, %s, %s, %s, 'failed', %s::jsonb, %s, %s, now(), now())",
                _params(
                    [
                        PythonObject(run_id),
                        PythonObject(node_id),
                        PythonObject(node_name),
                        PythonObject(node_type),
                        json_dumps(input_snapshot),
                        PythonObject(step_error),
                        PythonObject(latency_ms),
                    ]
                ),
            )

        var step_done = Python.dict()
        step_done["type"] = PythonObject("step_done")
        step_done["run_id"] = PythonObject(run_id)
        step_done["node_id"] = PythonObject(node_id)
        step_done["status"] = PythonObject(step_status)
        step_done["output"] = step_output
        step_done["latency_ms"] = PythonObject(latency_ms)
        step_done["error"] = PythonObject(step_error)
        if stream:
            _emit_json(ch, step_done)

        if run_failed:
            break

    # finalize run row
    var finished = Python.dict()
    finished["type"] = PythonObject("run_finished")
    finished["run_id"] = PythonObject(run_id)
    if run_failed:
        final_out["status"] = PythonObject("failed")
        final_out["error"] = PythonObject(run_error)
        db_exec(
            driver,
            "UPDATE workflow_runs SET status='failed', output=%s::jsonb, error=%s, finished_at=now() WHERE id=%s",
            _params([json_dumps(final_out), PythonObject(run_error), PythonObject(run_id)]),
        )
    else:
        final_out["output"] = outputs
        final_out["steps"] = PythonObject(n)
        db_exec(
            driver,
            "UPDATE workflow_runs SET status='success', output=%s::jsonb, finished_at=now() WHERE id=%s",
            _params([json_dumps(final_out), PythonObject(run_id)]),
        )

    finished["status"] = final_out["status"]
    finished["output"] = final_out["output"]
    finished["error"] = PythonObject(run_error)
    if stream:
        _emit_json(ch, finished)

    return final_out
