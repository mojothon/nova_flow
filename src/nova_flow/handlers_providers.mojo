"""LLM provider configuration handlers (``/api/providers``)."""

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

comptime _PROV_COLS: String = (
    "id, name, base_url, api_key, default_model, env_var, is_default, enabled, created_at"
)


def _params(items: List[PythonObject]) raises -> PythonObject:
    var plist = Python.list()
    for i in range(len(items)):
        _ = plist.append(items[i])
    return plist


def list_providers(req: NovaRequest) raises -> Response:
    """GET /api/providers?limit=&offset=&enabled= — list providers."""
    try:
        var driver = db.connect()
        var limit = query_int(req, "limit", 100)
        var offset = query_int(req, "offset", 0)
        var enabled = query_str(req, "enabled")

        var where = "TRUE"
        var params = Python.list()
        if enabled != "":
            where += " AND enabled = %s"
            var flag = enabled == "1" or enabled == "true"
            _ = params.append(PythonObject(flag))

        var count_row = db.query_one(
            driver,
            "SELECT COUNT(*) AS n FROM llm_providers WHERE " + where,
            params,
        )
        _ = params.append(PythonObject(limit))
        _ = params.append(PythonObject(offset))
        var rows = db.query_all(
            driver,
            "SELECT " + _PROV_COLS + " FROM llm_providers WHERE " + where
            + " ORDER BY id ASC LIMIT %s OFFSET %s",
            params,
        )
        var resp = Python.dict()
        resp["items"] = rows
        resp["total"] = count_row.value()["n"]
        return json_resp(resp)
    except e:
        return error_resp(String(e), 500)


def create_provider(req: NovaRequest) raises -> Response:
    """POST /api/providers — ``{name, base_url, api_key?, default_model?,
    env_var?, is_default?}``."""
    try:
        var driver = db.connect()
        var body = parse_body(req)
        if not body:
            return error_resp("invalid JSON body", 400)
        var data = body.value()
        var name = db.py_str(data.get("name", PythonObject("")))
        if name == "":
            return error_resp("name is required", 422)
        var base_url = db.py_str(data.get("base_url", PythonObject("")))
        if base_url == "":
            return error_resp("base_url is required", 422)
        var api_key = db.py_str(data.get("api_key", PythonObject("")))
        var default_model = db.py_str(data.get("default_model", PythonObject("gpt-4o")))
        var env_var = db.py_str(data.get("env_var", PythonObject("OPENAI_API_KEY")))
        var is_default = db.py_bool(data.get("is_default", PythonObject(False)))

        # Only one provider may be the default at a time.
        if is_default:
            db.exec(
                driver,
                "UPDATE llm_providers SET is_default = FALSE WHERE is_default = TRUE",
                _params([]),
            )
        var new_id = db.insert_returning(
            driver,
            "INSERT INTO llm_providers (name, base_url, api_key, default_model, env_var, is_default) "
            "VALUES (%s, %s, %s, %s, %s, %s) RETURNING id",
            _params(
                [
                    PythonObject(name),
                    PythonObject(base_url),
                    PythonObject(api_key),
                    PythonObject(default_model),
                    PythonObject(env_var),
                    PythonObject(is_default),
                ]
            ),
        )
        var row = db.query_one(
            driver,
            "SELECT " + _PROV_COLS + " FROM llm_providers WHERE id = %s",
            _params([PythonObject(new_id)]),
        )
        return json_resp(row.value(), 201)
    except e:
        return error_resp(String(e), 500)


def update_provider(req: NovaRequest) raises -> Response:
    """PUT /api/providers/{id} — partial update."""
    try:
        var driver = db.connect()
        var pv_id = path_int(req, "id")
        var body = parse_body(req)
        if not body:
            return error_resp("invalid JSON body", 400)
        var data = body.value()

        var sets = List[String]()
        var params = Python.list()
        var is_default = data.get("is_default", PythonObject())
        var fields = Python.evaluate("lambda: ['name','base_url','api_key','default_model','env_var','enabled']")()
        var fields_len = Int(py=Python.int(Python.evaluate("lambda l: len(l)")(fields)))
        for i in range(fields_len):
            var key = db.py_str(fields[PythonObject(i)])
            var v = data.get(PythonObject(key), PythonObject())
            if not db.is_none(v):
                sets.append(key + " = %s")
                _ = params.append(PythonObject(db.py_str(v)))

        if not db.is_none(is_default):
            if db.py_bool(is_default):
                db.exec(
                    driver,
                    "UPDATE llm_providers SET is_default = FALSE WHERE is_default = TRUE AND id != %s",
                    _params([PythonObject(pv_id)]),
                )
            sets.append("is_default = %s")
            _ = params.append(PythonObject(db.py_bool(is_default)))

        if len(sets) == 0:
            return error_resp("no fields to update", 422)

        var set_sql = ""
        for i in range(len(sets)):
            if i > 0:
                set_sql += ", "
            set_sql += sets[i]
        _ = params.append(PythonObject(pv_id))
        _ = db.exec(
            driver,
            "UPDATE llm_providers SET " + set_sql + " WHERE id = %s",
            params,
        )
        var row = db.query_one(
            driver,
            "SELECT " + _PROV_COLS + " FROM llm_providers WHERE id = %s",
            _params([PythonObject(pv_id)]),
        )
        if not row:
            return error_resp("provider not found", 404)
        return json_resp(row.value())
    except e:
        return error_resp(String(e), 500)


def delete_provider(req: NovaRequest) raises -> Response:
    """DELETE /api/providers/{id}."""
    try:
        var driver = db.connect()
        var pv_id = path_int(req, "id")
        var row = db.query_one(
            driver,
            "SELECT id FROM llm_providers WHERE id = %s",
            _params([PythonObject(pv_id)]),
        )
        if not row:
            return error_resp("provider not found", 404)
        db.exec(
            driver,
            "DELETE FROM llm_providers WHERE id = %s",
            _params([PythonObject(pv_id)]),
        )
        var resp = Python.dict()
        resp["deleted"] = PythonObject(pv_id)
        return json_resp(resp)
    except e:
        return error_resp(String(e), 500)
