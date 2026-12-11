"""Nova Flow integration test — engine execution against PostgreSQL.

Run with:  pixi run test   (sets NOVA_FLOW_ECHO=1)
Requires a running PostgreSQL with the nova_flow role/database (see
scripts/setup_db.sh).
"""

from std.python import Python, PythonObject

from nova.http.sse import SseChannel

from nova_flow import db
from nova_flow.engine import execute_run


def _check(mut failures: Int, name: String, cond: Bool, detail: String):
    if cond:
        print("PASS  ", name)
    else:
        failures += 1
        print("FAIL  ", name, "->", detail)


def _graph() raises -> PythonObject:
    """transform -> condition -> llm  DAG."""
    var graph = Python.dict()
    var nodes = Python.list()
    var n1 = Python.dict()
    n1["id"] = "n1"
    n1["name"] = "greet"
    n1["type"] = "transform"
    var c1 = Python.dict()
    c1["template"] = "Hello {{input.name}}!"
    n1["config"] = c1
    nodes.append(n1)
    var n2 = Python.dict()
    n2["id"] = "n2"
    n2["name"] = "check"
    n2["type"] = "condition"
    var c2 = Python.dict()
    c2["expr"] = "{{input.flag}} equals yes"
    n2["config"] = c2
    nodes.append(n2)
    var n3 = Python.dict()
    n3["id"] = "n3"
    n3["name"] = "reply"
    n3["type"] = "llm"
    var c3 = Python.dict()
    c3["prompt"] = "Compose a reply using: {{n1.text}}"
    c3["model"] = ""
    n3["config"] = c3
    nodes.append(n3)
    graph["nodes"] = nodes
    var edges = Python.list()
    var e1 = Python.dict()
    e1["from"] = "n1"
    e1["to"] = "n2"
    edges.append(e1)
    var e2 = Python.dict()
    e2["from"] = "n2"
    e2["to"] = "n3"
    e2["condition"] = "true"
    edges.append(e2)
    graph["edges"] = edges
    return graph


def main() raises:
    var failures = 0
    var driver = db.connect()
    db.init_schema(driver)

    # 1. insert workflow
    var wf_id = db.insert_returning(
        driver,
        "INSERT INTO workflows (name, description, graph) VALUES (%s, %s, %s) RETURNING id",
        Python.list(
            PythonObject("test flow"),
            PythonObject("integration test"),
            db.json_dumps(_graph()),
        ),
    )
    _check(failures, "insert workflow", wf_id > 0, "wf_id=" + String(wf_id))

    # 2. insert run
    var run_input = Python.dict()
    run_input["name"] = "Nova"
    run_input["flag"] = "yes"
    var run_id = db.insert_returning(
        driver,
        "INSERT INTO workflow_runs (workflow_id, status, trigger_type, input) VALUES (%s, 'pending', 'test', %s) RETURNING id",
        Python.list(PythonObject(wf_id), db.json_dumps(run_input)),
    )
    _check(failures, "insert run", run_id > 0, "run_id=" + String(run_id))

    # 3. execute
    var ch = SseChannel()
    var out = execute_run(driver, run_id, _graph(), run_input, False, ch)
    var status = db.py_str(out.get("status", PythonObject("")))
    _check(failures, "execute_run status", status == "success", "status=" + status)

    # 4. steps persisted
    var rows = db.query_all(
        driver,
        "SELECT node_id, node_type, status, output FROM run_steps WHERE run_id = %s ORDER BY id",
        Python.list(PythonObject(run_id)),
    )
    _check(failures, "3 steps persisted", len(rows) == 3, "count=" + String(len(rows)))
    if len(rows) == 3:
        try:
            for i in range(3):
                var r = rows[i]
                var st = db.py_str(r.get("status", PythonObject("")))
                _check(
                    failures,
                    "step " + db.py_str(r.get("node_id", PythonObject(""))) + " success",
                    st == "success",
                    "status=" + st,
                )
            # transform output must be substituted
            var t_out = rows[0].get("output", PythonObject())
            var text = db.py_str(t_out.get("text", PythonObject("")))
            _check(failures, "transform substitution", text == "Hello Nova!", "text=" + text)
            # llm echo output
            var l_out = rows[2].get("output", PythonObject())
            var ltext = db.py_str(l_out.get("text", PythonObject("")))
            _check(failures, "llm echo output", ltext.byte_length() > 0, "text=" + ltext)
        except e:
            print("CAUGHT:", String(e))
            _check(failures, "step inspection", False, "exception: " + String(e))

    # 5. run row final status
    var run_row = db.query_one(
        driver,
        "SELECT status FROM workflow_runs WHERE id = %s",
        Python.list(PythonObject(run_id)),
    )
    if run_row:
        _check(
            failures,
            "run status success",
            db.py_str(run_row.value().get("status", PythonObject(""))) == "success",
            "status=" + db.py_str(run_row.value().get("status", PythonObject(""))),
        )
    else:
        _check(failures, "run row found", False, "missing")

    # 6. cleanup
    _ = db.exec(driver, "DELETE FROM workflows WHERE id = %s", Python.list(PythonObject(wf_id)))

    print()
    if failures == 0:
        print("ALL TESTS PASSED")
    else:
        print(String(failures) + " TEST(S) FAILED")
        raise Error("test failures: " + String(failures))
