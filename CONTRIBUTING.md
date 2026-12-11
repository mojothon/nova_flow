# Contributing

Thanks for helping improve Nova Flow.

## Development setup

```bash
pixi install
bash scripts/setup_db.sh   # one-time PostgreSQL role/database bootstrap
pixi run test
pixi run bin
pixi run smoke
```

Nova 5.x requires the server to be built as a native binary linked against
`libpython3.14`; use `pixi run server` instead of `mojo run main.mojo`.

## Pull requests

- Keep changes focused and include a test (or a smoke assertion) for behavior
  changes.
- Run `pixi run test` and `pixi run smoke` before opening a PR.
- Update `CHANGELOG.md` for user-visible changes.
- Do not commit `.pixi/`, `output/`, `*.mojoc`, `nova_flow_bin`, database
  files, or real API keys.

## Commit messages

Use Conventional Commits with a scope, for example:

```
fix(api): keep JSONB workflow graphs as objects
docs(readme): document the Nova 5.0.2 build path
```
