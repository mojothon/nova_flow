"""Nova app assembly for Nova Flow.

``build_app()`` returns a fully wired :class:`Nova` instance reused by
``main.mojo`` (real server) and the TestClient suite:

- permissive CORS for the Next.js dev frontend;
- PostgreSQL-backed API routes (workflows / runs / providers / stats);
- workflow execution, both synchronous and SSE-streamed;
- OpenAPI 3.0 spec at ``/openapi.json`` + Swagger UI at ``/docs``.
"""

from std.collections import Optional
from std.python import Python, PythonObject

from nova import Nova, NovaRequest, Response
from nova.http.responses import html, json
from nova.middlewares.cors import CORSMiddleware
from nova.openapi import emit_openapi_from_router, swagger_ui_html

from nova_flow import db
from nova_flow.handlers_common import error_resp, json_resp
from nova_flow.handlers_providers import (
    create_provider,
    delete_provider,
    list_providers,
    update_provider,
)
from nova_flow.handlers_runs import (
    get_run,
    list_runs,
    run_workflow_stream,
    run_workflow_sync,
)
from nova_flow.handlers_stats import dashboard_stats
from nova_flow.handlers_workflows import (
    create_workflow,
    delete_workflow,
    get_workflow,
    list_workflows,
    toggle_workflow,
    update_workflow,
)
from nova_flow.version import version


comptime _SPEC_KEY: String = "nova_flow_openapi_spec"


def _set_openapi_spec(spec: PythonObject) raises:
    var sys = Python.import_module("sys")
    var setitem = Python.evaluate("lambda m, k, v: m.__setitem__(k, v)")
    _ = setitem(sys.modules, PythonObject(_SPEC_KEY), spec)


def health(req: NovaRequest) raises -> Response:
    """GET /health — liveness + DB readiness."""
    try:
        var driver = db.connect()
        var row = db.query_one(driver, "SELECT 1 AS ok", Python.list())
        var d = Python.dict()
        d["status"] = PythonObject("ok")
        d["service"] = PythonObject("nova_flow")
        d["version"] = PythonObject(version())
        d["database"] = PythonObject("ok")
        return json_resp(d)
    except e:
        var d = Python.dict()
        d["status"] = PythonObject("degraded")
        d["service"] = PythonObject("nova_flow")
        d["version"] = PythonObject(version())
        d["database"] = PythonObject("error: " + String(e))
        return json_resp(d, 503)


def api_openapi(req: NovaRequest) raises -> Response:
    """GET /openapi.json — the cached OpenAPI 3.0 spec.

    ``emit_openapi_from_router`` already returns a complete JSON document
    (a ``String``), so it must be emitted as-is — serializing it again with
    ``json.dumps`` would double-encode the text into a JSON string literal,
    and Swagger UI would reject it ("does not specify a valid version
    field").
    """
    try:
        var sys = Python.import_module("sys")
        var spec = sys.modules[PythonObject(_SPEC_KEY)]
        return json(String(spec), 200)
    except:
        return error_resp("openapi spec not initialized", 500)


def api_docs(req: NovaRequest) raises -> Response:
    """GET /docs — Swagger UI for the API."""
    return html(swagger_ui_html())


def build_app() raises -> Nova:
    """Build the Nova app with all Nova Flow routes registered."""
    # Ensure the PostgreSQL schema exists (idempotent DDL) before serving.
    var driver = db.connect()
    db.init_schema(driver)

    var app = Nova()

    # The Next.js frontend calls this backend cross-origin in dev.
    var cors = CORSMiddleware.permissive()
    app.add_middleware(cors.install())

    # Liveness
    app.get("/health", health)

    # Workflows
    app.get("/api/workflows", list_workflows)
    app.post("/api/workflows", create_workflow)
    app.get("/api/workflows/{id}", get_workflow)
    app.put("/api/workflows/{id}", update_workflow)
    app.delete("/api/workflows/{id}", delete_workflow)
    app.post("/api/workflows/{id}/toggle", toggle_workflow)

    # Execution
    app.post("/api/workflows/{id}/run", run_workflow_sync)
    app.post("/api/workflows/{id}/run/stream", run_workflow_stream)

    # Runs
    app.get("/api/runs", list_runs)
    app.get("/api/runs/{id}", get_run)

    # LLM providers
    app.get("/api/providers", list_providers)
    app.post("/api/providers", create_provider)
    app.put("/api/providers/{id}", update_provider)
    app.delete("/api/providers/{id}", delete_provider)

    # Dashboard stats
    app.get("/api/stats", dashboard_stats)

    # Generate the OpenAPI spec from the API routes and cache it.
    var router = app.router.take()
    var spec = emit_openapi_from_router(
        router,
        "Nova Flow API",
        version(),
        "AI-native workflow backend management system: Nova (Mojo) + "
        "PostgreSQL serves workflow definitions, executions and LLM "
        "provider configs to a Next.js frontend.",
    )
    _set_openapi_spec(spec)
    app.router = Optional(router^)

    # API docs
    app.get("/openapi.json", api_openapi)
    app.get("/docs", api_docs)

    return app^
