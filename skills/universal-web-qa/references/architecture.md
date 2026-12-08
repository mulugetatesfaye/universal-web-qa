# Architecture

Universal Web QA is a pnpm monorepo. Interfaces are shared schemas; implementations are independent packages. The core engine never depends on an MCP server, a specific AI agent, or a hosted model API.

## Packages

| Package | Responsibility | Phase 1 status |
| --- | --- | --- |
| `@uwqa/shared` | Typed errors, cancellation/timeouts, path confinement, redaction, IDs | Implemented |
| `@uwqa/schemas` | Zod schemas: config, project profile, tool status, findings, evidence | Implemented |
| `@uwqa/config` | Defaults, deep merge, legacy migration, env overrides, validation | Implemented |
| `@uwqa/project-detector` | Filesystem scan, framework detection, route hints, env-var names, metadata | Implemented |
| `@uwqa/providers` | Tool descriptors and capability detection (dependency/binary probes) | Detection only |
| `@uwqa/core` | Redacting Pino logger, cancellable pipeline runner, environment info | Implemented |
| `@uwqa/cli` | `uwqa` executable (init, inspect, tools, config) | Phase 1 commands |

Planned packages: `evidence` (content-addressed artifacts), `reporting` (JSON/Markdown/HTML), test providers (Playwright, axe, Lighthouse, API, security), diagnosis/remediation. They arrive with their phases; none are stubbed with fake behavior.

## Execution pipeline

The intended end-to-end pipeline is:

1. Project discovery — **implemented** (`inspect`)
2. Environment inspection — **implemented** (`inspectEnvironment`)
3. Application exploration — planned (requires a running app)
4. Route and feature inventory — static hints implemented; browser discovery planned
5. Risk-based test planning — planned
6. Tool availability detection — **implemented** (`tools`)
7. Test execution — planned
8. Evidence collection — planned
9. Finding normalization — schemas implemented; producers planned
10. Root-cause diagnosis — planned
11. Remediation proposal — planned
12. Explicit approval — schema-level invariant (`requireApproval: true`)
13. Approved modification — planned
14. Regression testing — planned
15. Final reporting — planned

`@uwqa/core`'s `Pipeline` executes stages sequentially with per-stage timeouts, external cancellation, event emission, and partial stage records. Stages default to "skipped" once a predecessor fails, so no later stage runs on broken state.

## Data flow

```
CLI flags ─┐
ENV overrides ─┼─> loadConfig ─> UwqaConfig (Zod-validated)
config file ──┘

inspect: root ─> walkProject ─> detector modules ─> ProjectProfile (Zod-validated)
tools:   ToolDescriptor[] + probes ─> ToolStatus[] (Zod-validated)
```

All command output that leaves the process is either schema-validated JSON or a deterministic text rendering.

## Portability

The CLI is the single execution surface. The planned MCP server and skill will call the same package APIs; no business logic may live only in an interface adapter.
