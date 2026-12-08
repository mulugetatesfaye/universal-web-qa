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
| `@uwqa/browser` | Browser/page abstraction plus a lazy Playwright provider for Chromium, Firefox, and WebKit | Implemented |
| `@uwqa/crawler` | Bounded breadth-first crawl with URL normalization and scope checks | Implemented |
| `@uwqa/accessibility` | axe-core loading/injection, result validation, finding mapping | Implemented |
| `@uwqa/performance` | Optional Lighthouse execution, metric normalization, budgets, findings | Implemented |
| `@uwqa/responsive` | Multi-viewport overflow and viewport-meta probes, findings | Implemented |
| `@uwqa/visual` | PNG comparison, baseline manifest, approval-gated baseline writes | Implemented |
| `@uwqa/compatibility` | Cross-browser run mapping, unavailable-engine reporting, findings | Implemented |
| `@uwqa/security` | Passive header/DOM checks, security findings, detection-only tool mapping | Implemented |
| `@uwqa/api` | OpenAPI 3.x/Swagger 2.0 parsing, safe GET/HEAD contract checks, API findings | Implemented |
| `@uwqa/evidence` | Content-addressed evidence store, per-run index, integrity verification | Implemented |
| `@uwqa/findings` | Persistent lifecycle store, reconciliation, transitions, summaries | Implemented |
| `@uwqa/reporting` | Markdown, self-contained HTML, and JSON report renderers | Implemented |
| `@uwqa/runner` | Audit orchestration, phase passes, evidence capture, validated run reports | Implemented |
| `uwqa` CLI | `init`, `inspect`, `tools`, `config`, `scan`, `run`, `report`, `visual approve`, `findings` | Implemented |

Planned capabilities: SEO/functional providers, active security scanning, diagnosis/remediation, and the MCP server. They arrive with their phases; none are stubbed with fake behavior. Semgrep/ZAP/Trivy remain detection-only.

## Execution pipeline

The intended end-to-end pipeline is:

1. Project discovery — **implemented** (`inspect`)
2. Environment inspection — **implemented** (`inspectEnvironment`)
3. Application exploration — **partial** (`scan`/`run` crawl links; no interaction or authentication)
4. Route and feature inventory — static hints and crawled pages implemented; interaction discovery planned
5. Risk-based test planning — planned
6. Tool availability detection — **implemented** (`tools`; Lighthouse/Chrome absence becomes `unavailable`)
7. Test execution — **partial** (accessibility, responsive, performance, visual, cross-browser, passive security, and API contract modules; functional/UI/SEO and active security execute nothing)
8. Evidence collection — **implemented** for axe JSON, violation screenshots, responsive and visual captures, sanitized performance results, passive security observations, and sanitized API outcomes (HAR/trace and API bodies planned)
9. Finding normalization — **implemented** for the implemented modules; other producers and active security planned
10. Finding persistence and lifecycle — **implemented** (`run`, `findings`)
11. Root-cause diagnosis — planned
12. Remediation proposal — planned
13. Explicit approval — schema-level invariant (`requireApproval: true`); lifecycle transitions and `visual approve --confirm` are explicit commands
14. Approved modification — planned (visual baselines are the only approved artifact write)
15. Regression testing — **partial** (re-runs reconcile findings and compare visual baselines; no automatic fix proof)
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
    -> Playwright session (primary engine, one viewport)
    -> crawlSite (BFS, scope + limits)
       -> axe-core on each successful page
       -> content-addressed axe JSON evidence + screenshot on violations
       -> map violations to findings (severity + priority)
    -> evidence index
    -> runReportSchema.validate
    -> <outputDir>/runs/<runId>/report.json

run adds:
    -> during crawl, passive security headers + DOM probe -> security findings, evidence only on issues
    -> responsive pass (per configured viewport) -> responsive findings + captures
    -> visual pass (per configured viewport) -> read baselines, compare, visual findings
    -> compatibility pass (primary engine reuses crawl, others crawl per engine)
    -> performance pass (injectable Lighthouse) -> budget findings
    -> API pass (local JSON spec, same-origin GET/HEAD only) -> status/content-type findings
    -> reconcile <outputDir>/findings.json by deterministic finding ID
    -> save canonical report.json with lifecycle statuses and module sections
    -> verify evidence hashes
    -> render configured report.md / report.html
    -> summarize lifecycle and artifacts

report:
    -> explicit or latest valid run
    -> overlays current lifecycle statuses from findings.json
    -> verifies evidence
    -> renders Markdown/HTML/JSON (confined, overwrite-guarded)

visual approve:
    -> requires --confirm; re-verifies screenshot hashes and sizes
    -> writes manifest.json + images/ atomically (only baseline writer)

findings:
    -> list/filter or explicitly transition a persisted finding
```

All command output that leaves the process is either schema-validated JSON or a deterministic text rendering.

## Portability

The CLI is the single execution surface. The planned MCP server and skill will call the same package APIs; no business logic may live only in an interface adapter.
