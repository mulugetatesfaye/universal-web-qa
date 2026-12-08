# Architecture

Universal Web QA is a pnpm monorepo. Interfaces are shared schemas; implementations are independent packages. The core engine never depends on an MCP server, a specific AI agent, or a hosted model API.

## Packages

| Package | Responsibility | Status |
| --- | --- | --- |
| `@uwqa/shared` | Typed errors, cancellation/timeouts, path confinement, redaction, IDs | Implemented |
| `@uwqa/schemas` | Zod schemas: config, project profile, tool status, findings, lifecycle, evidence, run report | Implemented |
| `@uwqa/config` | Defaults, deep merge, legacy migration, env overrides, validation | Implemented |
| `@uwqa/project-detector` | Filesystem scan, framework detection, route hints, env-var names, metadata | Implemented |
| `@uwqa/providers` | Tool descriptors and capability detection (dependency/binary probes) | Detection only |
| `@uwqa/core` | Redacting Pino logger, cancellable pipeline runner, environment info | Implemented |
| `@uwqa/browser` | Browser/page abstraction plus a lazy Playwright Chromium provider | Implemented |
| `@uwqa/crawler` | Bounded breadth-first crawl with URL normalization and scope checks | Implemented |
| `@uwqa/accessibility` | axe-core loading/injection, result validation, finding mapping | Implemented |
| `@uwqa/evidence` | Content-addressed evidence store, per-run index, integrity verification | Implemented |
| `@uwqa/findings` | Persistent lifecycle store, reconciliation, transitions, summaries | Implemented |
| `@uwqa/reporting` | Markdown, self-contained HTML, and JSON report renderers | Implemented |
| `@uwqa/runner` | Audit orchestration, evidence capture, validated run reports | Implemented |
| `uwqa` CLI | `init`, `inspect`, `tools`, `config`, `scan`, `run`, `report`, `findings` | Implemented |

Planned packages: multi-module test providers (performance, SEO, API, security), diagnosis/remediation, and the MCP server. They arrive with their phases; none are stubbed with fake behavior.

## Execution pipeline

The intended end-to-end pipeline is:

1. Project discovery — **implemented** (`inspect`)
2. Environment inspection — **implemented** (`inspectEnvironment`)
3. Application exploration — **partial** (`scan`/`run` crawl links; no interaction or authentication)
4. Route and feature inventory — static hints and crawled pages implemented; interaction discovery planned
5. Risk-based test planning — planned
6. Tool availability detection — **implemented** (`tools`)
7. Test execution — **partial** (axe-core accessibility only, one viewport)
8. Evidence collection — **implemented** for axe JSON and violation screenshots (HAR/trace planned)
9. Finding normalization — **partial** (axe findings implemented; other producers planned)
10. Finding persistence and lifecycle — **implemented** (`run`, `findings`)
11. Root-cause diagnosis — planned
12. Remediation proposal — planned
13. Explicit approval — schema-level invariant (`requireApproval: true`); lifecycle transitions are explicit commands
14. Approved modification — planned
15. Regression testing — planned (re-runs reconcile findings, but no automatic fix proof)
16. Final reporting — JSON, Markdown, and HTML implemented

`@uwqa/core`'s `Pipeline` executes stages sequentially with per-stage timeouts, external cancellation, event emission, and partial stage records. Stages default to "skipped" once a predecessor fails, so no later stage runs on broken state.

## Data flow

```
CLI flags ─┐
ENV overrides ─┼─> loadConfig ─> UwqaConfig (Zod-validated)
config file ──┘

inspect: root ─> walkProject ─> detector modules ─> ProjectProfile (Zod-validated)
tools:   ToolDescriptor[] + probes ─> ToolStatus[] (Zod-validated)

scan/run:
  base URL + crawl config
    -> resolveWithin(outputDir) and validate base URL
    -> Playwright session (one viewport)
    -> crawlSite (BFS, scope + limits)
       -> axe-core on each successful page
       -> content-addressed axe JSON evidence + screenshot on violations
       -> map violations to findings (severity + priority)
    -> evidence index
    -> runReportSchema.validate
    -> <outputDir>/runs/<runId>/report.json

run adds:
    -> reconcile <outputDir>/findings.json by deterministic finding ID
    -> save canonical report.json with lifecycle statuses
    -> verify evidence hashes
    -> render configured report.md / report.html
    -> summarize lifecycle and artifacts

report:
    -> explicit or latest valid run
    -> overlays current lifecycle statuses from findings.json
    -> verifies evidence
    -> renders Markdown/HTML/JSON (confined, overwrite-guarded)

findings:
    -> list/filter or explicitly transition a persisted finding
```

All command output that leaves the process is either schema-validated JSON or a deterministic text rendering.

## Portability

The CLI is the single execution surface. The planned MCP server and skill will call the same package APIs; no business logic may live only in an interface adapter.
