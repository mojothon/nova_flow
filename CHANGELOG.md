# Changelog

All notable changes to this project are documented here.

## [0.2.0] — 2026-12-11

### Changed

- **升级到 Nova 5.0.2 / Mojo 1.2**: `pixi.toml` 的 pin 抬到
  `mojo >=1.2.0,<1.3`、`nova >=5.0.2,<6`、`flare >=0.4.2,<0.5`，并补齐
  `json >=0.2.1,<0.3`、`max >=26.5.0,<27`、`python >=3.14.11,<3.15`。
  5.0.2 的 `nova.mojoc` 用 Mojo 1.2.0 预编译，旧的 `<1.1` / `<0.4` 区间
  与之无交集，`pixi install` 无法求解。
- **构建链改为链接 libpython 的原生二进制**: 新增 `scripts/build.sh`，
  先 `mojo precompile src/nova_flow`，再链接 `-lpython3.14` 生成
  `nova_flow_bin`。Nova 5.x 的 HTTP core 直接调用 CPython C-API，
  `mojo run` 的 JIT 缺少 `PyGILState_*`，不能用于启动服务。
- **PostgreSQL 层直接使用 psycopg2**: Nova 5.0.2 的 `PostgresDriver`
  将结果行转换为原生 `Row`，JSONB 对象经 `String(py=value)` 会退化成
  Python repr（单引号字符串），导致工作流图无法执行。`db.mojo` 改为
  psycopg2 直连，保持 JSONB 为 Python dict/list，API 输出仍是标准 JSON。
- **LLM provider 导入路径**: `nova.llm.extra` → `nova.llm`，与 5.0.2
  的公开模块保持一致。
- **请求访问改用公开 API**: 路径参数走 `req.param()`、查询参数走
  `req.query()`，请求体直接按 UTF-8 解码原始字节（避免 `body_text()`
  把中文替换成 `?`）。
- **版本统一**: `src/nova_flow/version.mojo` 改为 `comptime __version__`，
  `pixi.toml`、recipe、README、docs 全部同步到 `0.2.0`。

### Added

- `scripts/test.sh`、`scripts/smoke.sh`、`scripts/publish.sh`：
  集成测试预检 PostgreSQL、HTTP 冒烟覆盖 CRUD/同步执行/SSE/统计/OpenAPI、
  发布按 `sort -V` 选择最高版本。
- `src/recipe.yaml`：conda 包声明，host 依赖 `nova/flare/json`，run 依赖与
  `pixi.toml` 同步，`package_contents` 门禁检查 `lib/mojo/nova_flow.mojoc`。
- `Makefile`、`mkdocs.yml`、`docs/index.md`、`docs/version.md`、
  `docs/images/banner.svg` / `banner.png`。
- `LICENSE`（MIT）、`.gitattributes`、`CONTRIBUTING.md`。
- `.gitignore` 补齐 `output/`、`*.mojoc`、`*.db*`、`nova_flow_bin`、
  `frontend/.next`、`frontend/.env.local` 等发布清洁规则。

### Fixed

- **工作流图 JSONB 读回为字符串**: 创建后返回的 `graph` 是带单引号的
  Python repr，`execute_run` 报 `'str' object has no attribute 'get'`。
  改用 psycopg2 后 JSONB 原样返回 dict，同步执行与 SSE 流都能跑通。
- **前端 SSE 尾帧丢失 / CRLF 不兼容**: `frontend/lib/api.ts` 在流结束时
  处理残留 buffer，并按 `\r?\n\r?\n` 兼容 CRLF 帧。
- **编译警告**: 去掉 `client.send(req^)` 的无效转移，修正文档字符串结尾。
- **构建脚本缺失**: `pixi.toml` 原先引用不存在的 `../nova/src`，且
  `rattler-build` 指向不存在的 recipe；现在都指向项目内文件。

### Verified

- `pixi install`：解析到 `nova 5.0.2` / `mojo 1.2.0` / `flare 0.4.2` /
  `json 0.2.1`。
- `pixi run bin`：`nova_flow_bin` 构建通过，无编译警告。
- `pixi run test`：10/10 集成检查通过（PostgreSQL + echo 模式）。
- `pixi run smoke`：健康检查、工作流 CRUD、同步执行、SSE、统计、
  OpenAPI/Swagger 全部通过。

## [0.1.0] — 2026-08-25

- 初版：Nova 0.5.x + PostgreSQL DAG 工作流引擎 + Next.js 控制台，
  支持 transform / condition / http / llm 节点、同步与 SSE 执行。
