# Version compatibility

nova_flow `0.2.0` targets the Nova `5.0.2` framework line and the Mojo `1.2`
toolchain. This is the same dependency set used by `nova_chat` `0.2.0`,
`nova_starter` `0.6.0`, and `nova-demo`, so the projects can share one
`mojo-force` environment.

| Component | Required range | Notes |
| --- | --- | --- |
| Nova | `>=5.0.2,<6` | `nova.mojoc` is precompiled with Mojo 1.2.0 |
| Mojo | `>=1.2.0,<1.3` | Older `<1.1` pins have no overlap with Nova 5.0.2 run pins |
| flare | `>=0.4.2,<0.5` | Nova 5.0.2 host/run dependency (HTTP + SSE) |
| json | `>=0.2.1,<0.3` | Nova 5.0.2 host/run dependency |
| max | `>=26.5.0,<27` | `nova.mojoc` public closure references `max.pipelines` |
| Python | `>=3.14.11,<3.15` | Binary link line uses `-lpython3.14` |
| psycopg2-binary | `>=2.9,<3` | PostgreSQL driver |

Both pins live in **two** places — `pixi.toml` (development) and
`src/recipe.yaml` (`requirements.host` + `requirements.run`, the published
package). Change both together: the recipe is what consumers install, and the
`host` requirements must be present so `mojo precompile nova_flow -I
${PREFIX}/lib/mojo` resolves every `.mojoc` dependency.

## History

| nova_flow | Nova | Mojo | Status |
| --- | --- | --- | --- |
| `0.2.0` | `>=5.0.2,<6` | `>=1.2.0,<1.3` | current |
| `0.1.0` | `>=0.5.3,<0.6` | `>=1.0.0` | superseded |

For the full change history, see the
[CHANGELOG](https://github.com/mojothon/nova_flow/blob/main/CHANGELOG.md).
