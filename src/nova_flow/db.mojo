"""Nova Flow database layer.

Owns the PostgreSQL connection (psycopg2 through Python interop), the
schema (DDL executed idempotently on startup), and the row/JSON
conversion helpers used by handlers and the workflow engine.

Nova 5.0.2's ``PostgresDriver`` converts result cells to native ``Row``
values; JSONB objects would be stringified through ``String(py=value)``
and come back as Python reprs.  Workflow graphs are JSONB, so this layer
talks to psycopg2 directly and keeps native Python dicts/lists intact.

Connection is configured via ``NOVA_FLOW_DB_URL`` (default
``postgresql://nova_flow:nova_flow_dev@127.0.0.1:5432/nova_flow``).
"""

from std.collections import List, Optional
from std.os import getenv
from std.python import Python, PythonObject


# ── Connection ─────────────────────────────────────────────────────────


struct PgConn(Movable):
    """A psycopg2 connection plus the thin operations Nova Flow needs."""

    var _conn: PythonObject

    def __init__(out self, conn: PythonObject):
        self._conn = conn

    def execute(
        mut self, sql: String, params: PythonObject
    ) raises -> PythonObject:
        """Run *sql* and return the live cursor (for fetch/description)."""
        var cursor = self._conn.cursor()
        _ = cursor.execute(PythonObject(sql), params)
        return cursor

    def commit(mut self) raises:
        """Commit the current transaction."""
        _ = self._conn.commit()

    def close(mut self):
        """Close the connection; idempotent and never raises."""
        try:
            _ = self._conn.close()
        except:
            pass


def db_url() -> String:
    """PostgreSQL connection URL (env override, dev default)."""
    return getenv(
        "NOVA_FLOW_DB_URL",
        "postgresql://nova_flow:nova_flow_dev@127.0.0.1:5432/nova_flow",
    )


def connect() raises -> PgConn:
    """Open a fresh PostgreSQL connection.

    Each call creates an independent psycopg2 connection so that
    concurrent executions (one per workflow run) never share a
    connection across threads.
    """
    var psycopg2 = Python.import_module("psycopg2")
    var conn = psycopg2.connect(PythonObject(db_url()))
    conn.autocommit = False
    return PgConn(conn)


# ── Schema ────────────────────────────────────────────────────────────


def init_schema(mut driver: PgConn) raises:
    """Create all tables/indexes if they do not yet exist."""
    var stmts = List[String]()
    stmts.append("""
        CREATE TABLE IF NOT EXISTS workflows (
            id BIGSERIAL PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            graph JSONB NOT NULL DEFAULT '{}'::jsonb,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """)
    stmts.append("""
        CREATE TABLE IF NOT EXISTS workflow_runs (
            id BIGSERIAL PRIMARY KEY,
            workflow_id BIGINT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
            status TEXT NOT NULL DEFAULT 'pending',
            trigger_type TEXT NOT NULL DEFAULT 'manual',
            input JSONB NOT NULL DEFAULT '{}'::jsonb,
            output JSONB,
            error TEXT,
            started_at TIMESTAMPTZ,
            finished_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """)
    stmts.append("""
        CREATE TABLE IF NOT EXISTS run_steps (
            id BIGSERIAL PRIMARY KEY,
            run_id BIGINT NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
            node_id TEXT NOT NULL,
            node_name TEXT NOT NULL,
            node_type TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            input JSONB,
            output JSONB,
            error TEXT,
            latency_ms BIGINT,
            started_at TIMESTAMPTZ,
            finished_at TIMESTAMPTZ
        )
        """)
    stmts.append("""
        CREATE TABLE IF NOT EXISTS llm_providers (
            id BIGSERIAL PRIMARY KEY,
            name TEXT NOT NULL UNIQUE,
            base_url TEXT NOT NULL,
            api_key TEXT NOT NULL DEFAULT '',
            default_model TEXT NOT NULL DEFAULT 'gpt-4o',
            env_var TEXT NOT NULL DEFAULT 'OPENAI_API_KEY',
            is_default BOOLEAN NOT NULL DEFAULT FALSE,
            enabled BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """)
    stmts.append("""
        CREATE INDEX IF NOT EXISTS idx_runs_workflow
            ON workflow_runs(workflow_id, created_at DESC)
        """)
    stmts.append("""
        CREATE INDEX IF NOT EXISTS idx_runs_status
            ON workflow_runs(status)
        """)
    stmts.append("""
        CREATE INDEX IF NOT EXISTS idx_steps_run
            ON run_steps(run_id)
        """)
    for i in range(len(stmts)):
        _ = driver.execute(stmts[i], Python.list())
    driver.commit()


# ── Python ↔ JSON helpers ─────────────────────────────────────────────


def json_dumps(obj: PythonObject) raises -> String:
    """Serialize a Python value to JSON (UTF-8 kept readable).

    ``default=str`` converts dates/decimals/bytes to strings so that
    PostgreSQL rows (timestamps, numerics) always serialize cleanly.
    """
    var py_dumps = Python.evaluate(
        "lambda o: __import__('json').dumps(o, ensure_ascii=False, default=str)"
    )
    return String(py_dumps(obj))


def json_loads(raw: String) raises -> PythonObject:
    """Parse a JSON string into a Python value."""
    var py_json = Python.import_module("json")
    return py_json.loads(PythonObject(raw))


def json_string(s: String) raises -> String:
    """Return *s* as a JSON string literal (quotes included, UTF-8 kept)."""
    return json_dumps(PythonObject(s))


def is_none(v: PythonObject) raises -> Bool:
    """True when a Python value is ``None``."""
    var pyfn = Python.evaluate("lambda o: o is None")
    return Int(py=Python.int(pyfn(v))) == 1


def get_field(obj: PythonObject, key: String) raises -> Optional[PythonObject]:
    """Fetch ``obj[key]`` without raising (``None`` when missing)."""
    try:
        return Optional[PythonObject](obj[PythonObject(key)])
    except:
        return None


def py_str(v: PythonObject) raises -> String:
    """Stringify a Python value (str stays as-is; others via str())."""
    var pyfn = Python.evaluate("lambda o: o if isinstance(o, str) else str(o)")
    return String(pyfn(v))


def py_int(v: PythonObject) raises -> Int:
    """Convert a Python value to Mojo Int."""
    return Int(py=Python.int(v))


def py_bool(v: PythonObject) raises -> Bool:
    """Convert a Python value to Mojo Bool."""
    var pyfn = Python.evaluate("lambda o: bool(o)")
    return Int(py=Python.int(pyfn(v))) == 1


# ── Query helpers (cursor → list[dict] / dict) ────────────────────────


def query_all(
    mut driver: PgConn, sql: String, params: PythonObject
) raises -> PythonObject:
    """Execute SQL and return every row as a list of dicts.

    Column names come from the cursor description, so callers never
    manage positional tuples.  psycopg2 hands back JSONB as native
    Python dicts/lists, which is exactly the shape the API emits.
    """
    var cursor = driver.execute(sql, params)
    var pyfn = Python.evaluate(
        "lambda cur: [dict(zip([d[0] for d in cur.description], r))"
        " for r in cur.fetchall()]"
    )
    return pyfn(cursor)


def query_one(
    mut driver: PgConn, sql: String, params: PythonObject
) raises -> Optional[PythonObject]:
    """Execute SQL and return the first row as a dict (``None`` if empty)."""
    var cursor = driver.execute(sql, params)
    var fetch = Python.evaluate("lambda cur: cur.fetchone()")
    var row = fetch(cursor)
    if is_none(row):
        return None
    var to_dict = Python.evaluate(
        "lambda cur, r: dict(zip([d[0] for d in cur.description], r))"
    )
    return Optional[PythonObject](to_dict(cursor, row))


def exec(
    mut driver: PgConn, sql: String, params: PythonObject
) raises:
    """Execute a write statement and commit immediately."""
    _ = driver.execute(sql, params)
    driver.commit()


def insert_returning(
    mut driver: PgConn, sql: String, params: PythonObject
) raises -> Int:
    """Execute ``INSERT ... RETURNING id`` and return the new id."""
    var cursor = driver.execute(sql, params)
    var row = Python.evaluate("lambda cur: cur.fetchone()")(cursor)
    driver.commit()
    return Int(py=row[0])
