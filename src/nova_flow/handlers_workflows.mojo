"""Workflow CRUD handlers (``/api/workflows``).

All handlers are ``raises thin`` route handlers: every error is caught
and converted to a JSON error response.
"""

from std.collections import List, Optional
from std.python import Python, PythonObject

from flare.http import Response

from nova.core.request import NovaRequest

from nova_flow import db
from nova_flow.handlers_common import (
    error_resp,
    json_resp,
    parse_body,
    path_int,
    query_int,
    query_str,
)


def _params(items: List[PythonObject]) raises -> PythonObject:
    """Build a psycopg2 parameter list from Mojo values."""
    var plist = Python.list()
    for i in range(len(items)):
        _ = plist.append(items[i])
    return plist


comptime _WF_COLS: String = (
    "id, name, description, graph, is_active, created_at, updated_at"
)


def _fetch_one(
    mut driver: db.PgConn, wf_id: Int
) raises -> Optional[PythonObject]:
    return db.query_one(
        driver,
        "SELECT " + _WF_COLS + " FROM workflows WHERE id = %s",
        _params([PythonObject(wf_id)]),
    )


def list_workflows(req: NovaRequest) raises -> Response:
    """GET /api/workflows?limit=&offset=&q= — list with pagination."""
    try:
        var driver = db.connect()
        var limit = query_int(req, "limit", 50)
        var offset = query_int(req, "offset", 0)
        var q = query_str(req, "q")

        var where = "TRUE"
        var params = Python.list()
        if q != "":
            where = "name ILIKE %s OR description ILIKE %s"
            _ = params.append(PythonObject("%" + q + "%"))
            _ = params.append(PythonObject("%" + q + "%"))

        var count_row = db.query_one(
            driver,
            "SELECT COUNT(*) AS n FROM workflows WHERE " + where,
            params,
        )
        _ = params.append(PythonObject(limit))
        _ = params.append(PythonObject(offset))
        var rows = db.query_all(
            driver,
            "SELECT " + _WF_COLS + " FROM workflows WHERE " + where
            + " ORDER BY updated_at DESC LIMIT %s OFFSET %s",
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


def get_workflow(req: NovaRequest) raises -> Response:
    """GET /api/workflows/{id} — one workflow with its graph."""
    try:
        var driver = db.connect()
        var row = _fetch_one(driver, path_int(req, "id"))
        if not row:
            return error_resp("workflow not found", 404)
        return json_resp(row.value())
    except e:
        return error_resp(String(e), 500)


def create_workflow(req: NovaRequest) raises -> Response:
    """POST /api/workflows — create ``{name, description?, graph?}``."""
    try:
        var driver = db.connect()
        var body = parse_body(req)
        if not body:
            return error_resp("invalid JSON body", 400)
        var data = body.value()
        var name = db.py_str(data.get("name", PythonObject("")))
        if name == "":
            return error_resp("name is required", 422)
        var desc = db.py_str(data.get("description", PythonObject("")))
        var graph = data.get("graph", Python.dict())
        var new_id = db.insert_returning(
            driver,
            "INSERT INTO workflows (name, description, graph) VALUES (%s, %s, %s::jsonb) RETURNING id",
            _params([PythonObject(name), PythonObject(desc), db.json_dumps(graph)]),
        )
        var row = _fetch_one(driver, new_id)
        return json_resp(row.value(), 201)
    except e:
        return error_resp(String(e), 500)


def update_workflow(req: NovaRequest) raises -> Response:
    """PUT /api/workflows/{id} — partial update of name/description/graph/is_active."""
    try:
        var driver = db.connect()
        var wf_id = path_int(req, "id")
        var body = parse_body(req)
        if not body:
            return error_resp("invalid JSON body", 400)
        var data = body.value()

        var sets = List[String]()
        var params = Python.list()

        var name = data.get("name", PythonObject())
        if not db.is_none(name):
            sets.append("name = %s")
            _ = params.append(PythonObject(db.py_str(name)))
        var desc = data.get("description", PythonObject())
        if not db.is_none(desc):
            sets.append("description = %s")
            _ = params.append(PythonObject(db.py_str(desc)))
        var graph = data.get("graph", PythonObject())
        if not db.is_none(graph):
            sets.append("graph = %s::jsonb")
            _ = params.append(PythonObject(db.json_dumps(graph)))
        var active = data.get("is_active", PythonObject())
        if not db.is_none(active):
            sets.append("is_active = %s")
            _ = params.append(PythonObject(db.py_bool(active)))

        if len(sets) == 0:
            return error_resp("no fields to update", 422)

        var set_sql = ""
        for i in range(len(sets)):
            if i > 0:
                set_sql += ", "
            set_sql += sets[i]
        _ = params.append(PythonObject(wf_id))

        _ = db.exec(
            driver,
            "UPDATE workflows SET " + set_sql + ", updated_at = now() WHERE id = %s",
            params,
        )
        var row = _fetch_one(driver, wf_id)
        if not row:
            return error_resp("workflow not found", 404)
        return json_resp(row.value())
    except e:
        return error_resp(String(e), 500)


def delete_workflow(req: NovaRequest) raises -> Response:
    """DELETE /api/workflows/{id} — delete (cascades runs/steps)."""
    try:
        var driver = db.connect()
        var wf_id = path_int(req, "id")
        var row = _fetch_one(driver, wf_id)
        if not row:
            return error_resp("workflow not found", 404)
        db.exec(
            driver,
            "DELETE FROM workflows WHERE id = %s",
            _params([PythonObject(wf_id)]),
        )
        var resp = Python.dict()
        resp["deleted"] = PythonObject(wf_id)
        return json_resp(resp)
    except e:
        return error_resp(String(e), 500)


def toggle_workflow(req: NovaRequest) raises -> Response:
    """POST /api/workflows/{id}/toggle — flip ``is_active``."""
    try:
        var driver = db.connect()
        var wf_id = path_int(req, "id")
        db.exec(
            driver,
            "UPDATE workflows SET is_active = NOT is_active, updated_at = now() WHERE id = %s",
            _params([PythonObject(wf_id)]),
        )
        var row = _fetch_one(driver, wf_id)
        if not row:
            return error_resp("workflow not found", 404)
        return json_resp(row.value())
    except e:
        return error_resp(String(e), 500)
