"""Dashboard statistics handler (``GET /api/stats``)."""

from std.collections import List
from std.python import Python, PythonObject

from flare.http import Response

from nova.core.request import NovaRequest

from nova_flow import db
from nova_flow.handlers_common import error_resp, json_resp


def _params() raises -> PythonObject:
    return Python.list()


def dashboard_stats(req: NovaRequest) raises -> Response:
    """GET /api/stats — aggregate counters for the dashboard.

    Includes workflow counts, run funnel, success rate, average
    latency, per-day run activity (last 7 days), node-type usage and
    top workflows by run count.
    """
    try:
        var driver = db.connect()
        var out = Python.dict()

        var wf = db.query_one(
            driver,
            "SELECT COUNT(*) AS total, "
            "COALESCE(SUM(CASE WHEN is_active THEN 1 ELSE 0 END), 0) AS active "
            "FROM workflows",
            _params(),
        )
        out["workflows_total"] = wf.value()["total"]
        out["workflows_active"] = wf.value()["active"]

        var runs = db.query_one(
            driver,
            "SELECT COUNT(*) AS total, "
            "COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) AS success, "
            "COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed, "
            "COALESCE(SUM(CASE WHEN status = 'running' OR status = 'pending' THEN 1 ELSE 0 END), 0) AS running, "
            "COALESCE(AVG(CASE WHEN status IN ('success','failed') "
            "  THEN EXTRACT(EPOCH FROM (finished_at - started_at)) * 1000 END), 0) AS avg_ms "
            "FROM workflow_runs",
            _params(),
        )
        var runs_row = runs.value()
        out["runs_total"] = runs_row["total"]
        out["runs_success"] = runs_row["success"]
        out["runs_failed"] = runs_row["failed"]
        out["runs_running"] = runs_row["running"]
        out["avg_latency_ms"] = runs_row["avg_ms"]
        var total = Int(py=Python.int(runs_row["total"]))
        var success = Int(py=Python.int(runs_row["success"]))
        if total > 0:
            out["success_rate"] = PythonObject(Float64(success) / Float64(total))
        else:
            out["success_rate"] = PythonObject(0)

        var daily = db.query_all(
            driver,
            "SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, COUNT(*) AS runs "
            "FROM workflow_runs WHERE created_at >= now() - interval '7 days' "
            "GROUP BY 1 ORDER BY 1",
            _params(),
        )
        out["runs_by_day"] = daily

        var node_types = db.query_all(
            driver,
            "SELECT node_type, COUNT(*) AS n FROM run_steps GROUP BY node_type ORDER BY n DESC",
            _params(),
        )
        out["node_type_counts"] = node_types

        var top = db.query_all(
            driver,
            "SELECT w.id, w.name, COUNT(r.id) AS runs FROM workflows w "
            "LEFT JOIN workflow_runs r ON r.workflow_id = w.id "
            "GROUP BY w.id, w.name ORDER BY runs DESC, w.id LIMIT 5",
            _params(),
        )
        out["top_workflows"] = top

        return json_resp(out)
    except e:
        return error_resp(String(e), 500)
