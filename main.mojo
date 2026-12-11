"""Nova Flow — AI-native workflow backend management system entry point.

Run with::

    pixi run mojo run -I src -I ../nova/src main.mojo

Then open http://127.0.0.1:8092/health (backend).  The Next.js frontend
in ``frontend/`` talks to this server on port 8092.
"""

from nova_flow.app import build_app


def main() raises:
    var app = build_app()
    print("Nova Flow backend listening on http://127.0.0.1:8092")
    app.run(host="127.0.0.1", port=8092)
