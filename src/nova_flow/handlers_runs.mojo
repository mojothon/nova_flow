"""Run management + workflow execution handlers.

- ``GET  /api/runs``                          — run history (paged)
- ``GET  /api/runs/{id}``                     — run detail incl. steps
- ``POST /api/workflows/{id}/run``            — synchronous execution
- ``POST /api/workflows/{id}/run/stream``     — execution streamed as SSE
"""

from std.collections import List, Optional
from std.python import Python, PythonObject

from flare.http import Response

from nova.core.request import NovaRequest
from nova.http.sse import SseChannel, stream_sse_response

from nova_flow import db
from nova_flow.engine import execute_run
from nova_flow.handlers_common import (
    error_resp,
    json_resp,
    parse_body,
    path_int,
    query_int,
    query_str,
    run_row_json,
)


def _params(items: List[PythonObject]) raises -> PythonObject:
    """Build a psycopg2 parameter list from Mojo values."""
    var plist = Python.list()
    for i in range(len(items)):
        _ = plist.append(items[i])
    return plist


def _load_workflow(
    mut driver: db.PgConn, wf_id: Int
) raises -> Optional[PythonObject]:
    return db.query_one(
        driver,
        "SELECT id, name, graph, is_active FROM workflows WHERE id = %s",
        _params([PythonObject(wf_id)]),
    )


def _extract_input(body: Optional[PythonObject]) raises -> PythonObject:
    """Run input: ``{"input": {...}}`` wins, else the whole body object."""
    if not body:
        return Python.dict()
    var data = body.value()
    var inner = data.get("input", PythonObject())
    if not db.is_none(inner) and py_bool_is_dict(inner):
        return inner
    if py_bool_is_dict(data):
        return data
    return Python.dict()


def py_bool_is_dict(v: PythonObject) raises -> Bool:
    return db.py_bool(Python.evaluate("lambda o: int(isinstance(o, dict))")(v))


def _create_run(
    mut driver: db.PgConn, wf_id: Int, run_input: PythonObject
) raises -> Int:
    return db.insert_returning(
        driver,
        "INSERT INTO workflow_runs (workflow_id, status, trigger_type, input) "
        "VALUES (%s, 'pending', 'manual', %s::jsonb) RETURNING id",
        _params([PythonObject(wf_id), db.json_dumps(run_input)]),
    )


def _run_detail(
    mut driver: db.PgConn, run_id: Int
) raises -> Optional[PythonObject]:
    """Run row + ordered steps, or ``None`` when the run does not exist."""
    var run_row = db.query_one(
        driver,
        "SELECT * FROM workflow_runs WHERE id = %s",
        _params([PythonObject(run_id)]),
    )
    if not run_row:
        return None
    var steps = db.query_all(
        driver,
        "SELECT id, node_id, node_name, node_type, status, input, output, error, "
        "latency_ms, started_at, finished_at FROM run_steps WHERE run_id = %s ORDER BY id",
        _params([PythonObject(run_id)]),
    )
    var detail = run_row_json(run_row.value())
    detail["steps"] = steps
    return Optional[PythonObject](detail)


def list_runs(req: NovaRequest) raises -> Response:
    """GET /api/runs?workflow_id=&status=&limit=&offset= — list runs."""
    try:
        var driver = db.connect()
        var limit = query_int(req, "limit", 50)
        var offset = query_int(req, "offset", 0)
        var wf_id = query_int(req, "workflow_id", -1)
        var status = query_str(req, "status")

        var where = "TRUE"
        var params = Python.list()
        if wf_id > 0:
            where += " AND workflow_id = %s"
            _ = params.append(PythonObject(wf_id))
        if status != "":
            where += " AND status = %s"
            _ = params.append(PythonObject(status))

        var count_row = db.query_one(
            driver,
            "SELECT COUNT(*) AS n FROM workflow_runs WHERE " + where,
            params,
        )
        _ = params.append(PythonObject(limit))
        _ = params.append(PythonObject(offset))
        var rows = db.query_all(
            driver,
            "SELECT * FROM workflow_runs WHERE " + where
            + " ORDER BY created_at DESC LIMIT %s OFFSET %s",
            params,
        )

        var resp = Python.dict()
        resp["items"] = rows
        resp["total"] = count_row.value()["n"]
        resp["limit"] = PythonObject(limit)
        resp["offset"] = PythonObject(offset)
        return json_resp(resp)
    except e:
        return error_resp(String(e), 500)


def get_run(req: NovaRequest) raises -> Response:
    """GET /api/runs/{id} — run detail with its steps."""
    try:
        var driver = db.connect()
        var run_id = path_int(req, "id")
        var detail = _run_detail(driver, run_id)
        if not detail:
            return error_resp("run not found", 404)
        return json_resp(detail.value())
    except e:
        return error_resp(String(e), 500)


def run_workflow_sync(req: NovaRequest) raises -> Response:
    """POST /api/workflows/{id}/run — execute synchronously, return the
    full run record (status, output, steps)."""
    try:
        var driver = db.connect()
        var wf_id = path_int(req, "id")
        var wf = _load_workflow(driver, wf_id)
        if not wf:
            return error_resp("workflow not found", 404)
        var graph = wf.value().get("graph", Python.dict())
        var run_input = _extract_input(parse_body(req))
        var run_id = _create_run(driver, wf_id, run_input)

        var empty_ch = SseChannel()
        _ = execute_run(driver, run_id, graph, run_input, False, empty_ch)

        var detail = _run_detail(driver, run_id)
        return json_resp(detail.value())
    except e:
        return error_resp(String(e), 500)


def run_workflow_stream(req: NovaRequest) raises -> Response:
    """POST /api/workflows/{id}/run/stream — execute and stream progress
    as SSE events (``run_started`` / ``step_start`` / ``step_done`` /
    ``run_finished``)."""
    try:
        var driver = db.connect()
        var wf_id = path_int(req, "id")
        var wf = _load_workflow(driver, wf_id)
        if not wf:
            return error_resp("workflow not found", 404)
        var graph = wf.value().get("graph", Python.dict())
        var run_input = _extract_input(parse_body(req))
        var run_id = _create_run(driver, wf_id, run_input)

        var ch = SseChannel()
        _ = execute_run(driver, run_id, graph, run_input, True, ch)
        ch.close()
        return stream_sse_response(ch^)
    except e:
        return error_resp(String(e), 500)
