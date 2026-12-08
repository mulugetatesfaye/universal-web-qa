# Architecture

Universal Web QA is a pnpm monorepo. Interfaces are shared schemas; implementations are independent packages. The core engine never depends on an MCP server, a specific AI agent, or a hosted model API.

## Packages

| Package | Responsibility | Status |
| --- | --- | --- |
| `@uwqa/shared` | Typed errors, cancellation/timeouts, path confinement, redaction, IDs | Implemented |
| `@uwqa/schemas` | Zod schemas: config, project profile, tool status, findings, evidence, run report | Implemented |
| `@uwqa/config` | Defaults, deep merge, legacy migration, env overrides, validation | Implemented |
| `@uwqa/project-detector` | Filesystem scan, framework detection, route hints, env-var names, metadata | Implemented |
| `@uwqa/providers` | Tool descriptors and capability detection (dependency/binary probes) | Detection only |
| `@uwqa/core` | Redacting Pino logger, cancellable pipeline runner, environment info | Implemented |
| `@uwqa/browser` | Browser/page abstraction plus a lazy Playwright Chromium provider | Implemented |
| `@uwqa/crawler` | Bounded breadth-first crawl with URL normalization and scope checks | Implemented |
| `@uwqa/accessibility` | axe-core loading/injection, result validation, finding mapping | Implemented |
| `@uwqa/runner` | Audit orchestration, content-addressed evidence, validated run reports | Implemented |
| `uwqa` CLI | `init`, `inspect`, `tools`, `config`, `scan` | Implemented |

Planned packages: multi-module test providers (performance, SEO, API, security), report renderers (Markdown/HTML), diagnosis/remediation, and the MCP server. They arrive with their phases; none are stubbed with fake behavior.

## Execution pipeline

The intended end-to-end pipeline is:

1. Project discovery — **implemented** (`inspect`)
2. Environment inspection — **implemented** (`inspectEnvironment`)
3. Application exploration — **partial** (`scan` crawls links; no interaction or authentication)
4. Route and feature inventory — static hints and crawled pages implemented; interaction discovery planned
5. Risk-based test planning — planned
6. Tool availability detection — **implemented** (`tools`)
7. Test execution — **partial** (axe-core accessibility only, one viewport)
8. Evidence collection — **partial** (axe JSON and violation screenshots; HAR/trace planned)
9. Finding normalization — **partial** (axe findings implemented; other producers planned)
10. Root-cause diagnosis — planned
11. Remediation proposal — planned
12. Explicit approval — schema-level invariant (`requireApproval: true`)
13. Approved modification — planned
14. Regression testing — planned
15. Final reporting — JSON run report implemented; Markdown/HTML planned

`@uwqa/core`'s `Pipeline` executes stages sequentially with per-stage timeouts, external cancellation, event emission, and partial stage records. Stages default to "skipped" once a predecessor fails, so no later stage runs on broken state.

## Data flow

```
CLI flags ─┐
ENV overrides ─┼─> loadConfig ─> UwqaConfig (Zod-validated)
config file ──┘

inspect: root ─> walkProject ─> detector modules ─> ProjectProfile (Zod-validated)
tools:   ToolDescriptor[] + probes ─> ToolStatus[] (Zod-validated)

scan:
  base URL + crawl config
    -> resolveWithin(outputDir) and validate base URL
    -> Playwright session (one viewport)
    -> crawlSite (BFS, scope + limits)
       -> axe-core on each successful page
       -> axe JSON evidence (always) + screenshot evidence (violations only)
       -> map violations to findings
    -> runReportSchema.validate
    -> <outputDir>/runs/<runId>/report.json
```

All command output that leaves the process is either schema-validated JSON or a deterministic text rendering.

## Portability

The CLI is the single execution surface. The planned MCP server and skill will call the same package APIs; no business logic may live only in an interface adapter.
