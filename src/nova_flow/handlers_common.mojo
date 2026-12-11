"""Shared helpers for Nova Flow HTTP handlers: JSON responses, body
parsing, path/query parameter access, and safe byte→String decoding
(no UTF-8 double-encoding).
"""

from std.collections import Optional
from std.python import Python, PythonObject

from flare.http import Response

from nova.core.request import NovaRequest
from nova.http.responses import json as _json_response

from nova_flow.db import json_dumps, json_loads


def json_resp(obj: PythonObject, status: Int = 200) raises -> Response:
    """Serialize a Python value to a JSON HTTP response."""
    return _json_response(json_dumps(obj), status)


def error_resp(msg: String, status: Int = 400) raises -> Response:
    """A JSON error response: ``{"error": "..."}``."""
    var d = Python.dict()
    d["error"] = PythonObject(msg)
    return json_resp(d, status)


def body_str(req: NovaRequest) raises -> String:
    """Decode the request body bytes as UTF-8.

    ``NovaRequest.body_text()`` replaces non-ASCII bytes with ``?``;
    decoding the raw byte span keeps Chinese input intact.
    """
    return String(unsafe_from_utf8=Span[UInt8, _](req.body))


def parse_body(req: NovaRequest) raises -> Optional[PythonObject]:
    """Parse the JSON request body; ``None`` when empty or invalid."""
    var raw = body_str(req)
    if raw == "":
        return None
    try:
        return Optional[PythonObject](json_loads(raw))
    except:
        return None


def path_str(req: NovaRequest, name: String, default: String = "") -> String:
    """Read a path parameter (e.g. ``{id}``)."""
    var value = req.param(name)
    return default if value == "" else value


def path_int(req: NovaRequest, name: String, default: Int = 0) -> Int:
    """Read an integer path parameter (e.g. ``{id}``)."""
    var raw = path_str(req, name)
    if raw == "":
        return default
    try:
        return Int(raw)
    except:
        return default


def query_str(req: NovaRequest, name: String, default: String = "") -> String:
    """Read a query-string parameter."""
    var value = req.query(name)
    return default if value == "" else value


def query_int(req: NovaRequest, name: String, default: Int) -> Int:
    """Read an integer query-string parameter."""
    var raw = query_str(req, name)
    if raw == "":
        return default
    try:
        return Int(raw)
    except:
        return default


def run_row_json(row: PythonObject) raises -> PythonObject:
    """Shape a ``workflow_runs`` row into the API JSON object."""
    var d = Python.dict()
    d["id"] = row.get("id", PythonObject())
    d["workflow_id"] = row.get("workflow_id", PythonObject())
    d["status"] = row.get("status", PythonObject())
    d["trigger_type"] = row.get("trigger_type", PythonObject())
    d["input"] = row.get("input", PythonObject())
    d["output"] = row.get("output", PythonObject())
    d["error"] = row.get("error", PythonObject())
    d["started_at"] = row.get("started_at", PythonObject())
    d["finished_at"] = row.get("finished_at", PythonObject())
    d["created_at"] = row.get("created_at", PythonObject())
    return d
