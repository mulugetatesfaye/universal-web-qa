# Architecture

Universal Web QA is a pnpm workspace of small, independently buildable TypeScript packages. Dependencies point downward only; nothing depends on the CLI.

```
apps/cli
  ├─> packages/config ─> packages/schemas ─> packages/shared
  ├─> packages/project-detector ─> packages/schemas, packages/shared
  ├─> packages/providers ─> packages/schemas, packages/shared
  ├─> packages/core ─> packages/shared
  ├─> packages/findings ─> packages/schemas, packages/shared
  ├─> packages/reporting ─> packages/evidence, packages/findings, packages/schemas
  └─> packages/runner
        ├─> packages/evidence ─> packages/schemas, packages/shared
        ├─> packages/accessibility ─> packages/browser, packages/schemas, packages/shared
        ├─> packages/performance ─> packages/schemas, packages/shared (optional lighthouse/chrome-launcher at runtime)
        ├─> packages/responsive ─> packages/browser, packages/schemas, packages/shared
        ├─> packages/visual ─> packages/schemas, packages/shared (PNG via Node zlib)
        ├─> packages/compatibility ─> packages/schemas, packages/shared
        ├─> packages/security ─> packages/browser, packages/schemas, packages/shared
        ├─> packages/api ─> packages/schemas, packages/shared
        ├─> packages/crawler ─> packages/browser, packages/shared
        ├─> packages/browser ─> packages/schemas, packages/shared
        └─> packages/schemas, packages/shared
```

## Packages

### `@uwqa/shared`

Cross-cutting primitives with no domain knowledge:

- `UwqaError` hierarchy with stable codes (`USAGE`, `CONFIG`, `NOT_FOUND`, `SECURITY`, `CAPABILITY`, `EXECUTION`, `TIMEOUT`, `CANCELLED`).
- `runWithTimeout` — races work against an abort promise, honors external `AbortSignal`s, normalizes abort reasons.
- Redaction helpers (`redactRecord`, `redactHeaders`, `redactUrlCredentials`, `redactEnvAssignments`).
- Path confinement (`isPathInside`, `resolveWithin`) that throws `SecurityError` on escapes.
- ID creation, text truncation, version constant.

### `@uwqa/schemas`

All persisted structures are Zod schemas and their inferred TypeScript types:

- `config` — versioned configuration with strict objects and approval invariants.
- `project` — project profile (`schemaVersion: 1`), framework/confidence enums, route hints.
- `tools` — tool status; `available` must match `status === 'available'`.
- `findings` — finding contract with bounded text, stable IDs, the five lifecycle statuses (`open`, `confirmed`, `false-positive`, `fixed`, `verified`), and derived priorities `P0`–`P4`.
- `lifecycle` — persistent finding records and store (`schemaVersion: 1`): first/last seen, last run, occurrences, capped history, actors.
- `evidence` — evidence references plus the per-run evidence index (`schemaVersion: 1`) with content hashes.
- `run` — `schemaVersion: 1` run report: crawl limits, page reports, accessibility counts, findings, evidence, warnings, summary priority counts, and optional `performance`, `responsive`, `visual`, `compatibility`, `security`, and `api` sections. Security and API sections record passive/check-mode status, coverage, sanitized observations, and unavailable reasons.

`derivePriority(severity, confidence)` is deterministic: severity rank plus a confidence offset, clamped to `P0`–`P4`.

### `@uwqa/config`

Default configuration, deep merge (arrays replace), legacy v0 migration, validation with readable `path: message` errors, and loading from JSON or ESM modules. Environment variables override only whitelisted fields.

### `@uwqa/providers`

Static descriptors for ten external tools and detection probes. Detection is injectable, so tests never touch the network or a real CLI. Modules are resolved with `require.resolve`; binaries run via `execFile` with no shell, a 64 KiB output cap, and a timeout. Windows `.bat`/`.cmd` launchers cannot be spawned without a shell, so `EINVAL`/`ENOENT` both mean "unavailable", not "broken".

### `@uwqa/project-detector`

Framework-independent static discovery:

- Deterministic breadth-first file walk with ignore rules and bounds (5000 files, depth 12).
- Framework detection by dependency and config-file evidence, with confidence and an explicit static-heuristics warning.
- Route hints for Next.js, SvelteKit, Nuxt, Astro, and static HTML. Route inventory is never claimed complete.
- Environment variable **names** only, from template files and `process.env`/`import.meta.env` usage. Real `.env` files are never opened.
- The final profile is validated against `projectProfileSchema`; internal failures become `ExecutionError`.

### `@uwqa/core`

- Pino logger writing to stderr with redaction paths.
- Sequential stage pipeline with per-stage timeouts, external cancellation, partial stage records, skip-on-failure semantics, and `stage:start`/`stage:end`/`pipeline:end` events.

### `@uwqa/browser`

Browser abstraction independent of Playwright so audits can be tested with fakes:

- `BrowserProvider` launches a `BrowserSession` with a viewport and browser engine (`chromium`, `firefox`, or `webkit`); `BrowserPage` exposes navigate, title, in-page evaluate, script injection, screenshot, and close.
- `createPlaywrightBrowserProvider` lazily imports Playwright, launches the selected engine headlessly, and preserves the page's CSP.
- Missing Playwright or a browser binary raises a `CapabilityError` with the install command instead of crashing.
- Session close is idempotent; cancellation aborts launch/navigation.

### `@uwqa/crawler`

Bounded breadth-first crawl:

- URL normalization: absolute http(s), no fragment, sorted query parameters, rejects credentials and URLs over 2048 characters.
- Same-origin by default; `allowExternalDomains` widens scope. Redirects outside scope are recorded as errors and not followed.
- Glob exclude patterns are compiled without arbitrary regular expressions.
- Caps: `maxPages`, `maxDepth`, 500 links per page, per-page timeout, external cancellation.
- Per-page navigation/HTTP/title/link errors are recorded, truncated, and redacted against the page URL; pages are always closed.

### `@uwqa/accessibility`

- Loads the bundled axe-core source and reads its version best-effort.
- Injects axe-core through page evaluation (no script tags), runs `axe.run(document, { resultTypes: ['violations','incomplete'] })`, and validates results with Zod.
- Maps violations to findings: impact → severity, deterministic IDs, priority derivation, truncated descriptions/recommendations/reproduction steps, evidence references, `remediation.available: false`.
- Automated findings are high confidence but not a manual review or compliance claim.

### `@uwqa/performance`

- Optional Lighthouse integration, loaded dynamically only when performance checks run; it is never installed automatically.
- `runLighthouse` launches Chrome through `chrome-launcher` and normalizes category scores plus LCP, CLS, TBT, FCP, Speed Index, and total bytes.
- Missing `lighthouse`, `chrome-launcher`, or Chrome raises `CapabilityError` with install guidance; the runner records status `unavailable` instead of fabricating a pass.
- `evaluatePerformanceBudgets` compares configured budgets (score higher-is-better, timing/CLS/size lower-is-better) and `mapPerformanceResultToFindings` creates deterministic `fnd_perf_*` findings per failure.
- Evidence stores only sanitized scores, metrics, and budget results, not the raw Lighthouse report.

### `@uwqa/responsive`

- `probeResponsivePage` evaluates in-page metrics: viewport width, document scroll width, viewport meta content, and up to ten offending elements with overflow pixels.
- `mapResponsiveCheckToFindings` creates `fnd_resp_*` findings for horizontal overflow (when enforced) and for missing/incorrect `width=device-width` meta at widths up to 768px.
- `responsiveEvidenceNeeded` limits evidence writes to checks that produce a finding.

### `@uwqa/visual`

- Dependency-free PNG decoding and comparison (`node:zlib`) for 8-bit RGB/RGBA non-interlaced images, with per-channel tolerance and a ratio threshold.
- Baselines live under a confined directory as `manifest.json` plus `images/<key>.png`; keys hash browser, viewport, and URL.
- Reads verify manifest size and SHA-256; writes are atomic.
- A run never writes baselines. `writeVisualBaselines` is called only by `uwqa visual approve --confirm` after evidence is re-verified.
- Mismatch findings (`fnd_vis_*`) recommend the explicit approval command and state that baselines are never updated automatically.

### `@uwqa/compatibility`

- Maps pages that fail in a specific engine to `fnd_comp_*` findings with the browser name and error.
- The runner performs the crawl per engine; unavailable engines are recorded as `unavailable`, never as passes.

### `@uwqa/security`

- `probeSecurityPage` evaluates in-page DOM evidence: meta CSP presence, up to 20 HTTP resources classified as active or passive mixed content, and up to 20 forms with resolved actions, methods, and password-field detection.
- `evaluateSecurityPage` normalizes navigation headers and produces CSP/HSTS/frame/XCTO/Referrer-Policy/Permissions-Policy states plus deterministic `fnd_sec_*` findings for missing protections, mixed content, and insecure form actions. HSTS is not applicable on HTTP; mixed content is only flagged on HTTPS.
- Sanitized observations are returned as `securityPageResultSchema` data and stored as evidence only for pages with issues. Header values and form contents are not persisted.
- `toSecurityIntegrations` maps detected Semgrep/ZAP/Trivy statuses to `detection-only` report entries. `createSecurityReport` marks a run partial when any page probe failed and counts pages with issues.

### `@uwqa/api`

- `parseApiSpec` accepts JSON OpenAPI 3.x and Swagger 2.0 only and requires a `paths` object; YAML and non-JSON documents are errors.
- `selectApiOperations` enumerates all methods but plans only same-origin GET/HEAD operations without path parameters, required query/header/cookie parameters, unresolved `$ref` parameters, authentication, or missing responses. It records skip counts and an operation limit.
- `runApiContractChecks` confines the spec to the project root, caps it at 2 MiB, sends `fetch` requests with `redirect: 'manual'`, a timeout, and no credentials/body, and cancels response bodies. It compares status and content type only.
- `mapApiFailuresToFindings` creates deterministic `fnd_api_*` findings: 5xx high, 4xx medium, 3xx low, request failures medium, and content-type mismatches low. Evidence and reproduction steps are non-destructive.

### `@uwqa/evidence`

- `EvidenceStore` writes content-addressed artifacts as `<sha256>.<ext>` and returns schema-validated references with project-relative POSIX paths, size, and creation time.
- Evidence IDs are derived from kind plus content digest, so identical content is stable and deduplicated.
- `writeIndex` emits `evidence/index.json` for the run.
- `verifyEvidence` re-hashes referenced artifacts and reports `verified`, `no-hash`, `missing`, `unreadable`, `hash-mismatch`, `size-mismatch`, or `unsafe-path` without throwing.

### `@uwqa/findings`

- `loadFindingStore`/`saveFindingStore` persist `<outputRoot>/findings.json`; writes are atomic (temp file plus rename) and validated before and after.
- `reconcileFindingStore` matches by deterministic finding ID: new findings become `open`; findings detected again after `fixed` or `verified` reopen; occurrences, first/last seen, last run, and history (capped at 100) are updated.
- `transitionFindingRecord` enforces the lifecycle graph and records actor, note, and run.
- `summarizeFindingStore` produces status counts and active/fixed-pending/verified/false-positive totals.
- Missing findings are never automatically transitioned; only an explicit user action can mark a finding fixed or verified.

### `@uwqa/reporting`

- `renderMarkdownReport`, `renderHtmlReport`, and `renderJsonReport` take a validated run report plus optional lifecycle and evidence-verification data.
- Markdown escapes dynamic text, uses tables for run, severity, priority, lifecycle, evidence, and page data, and includes reproduction steps, linked evidence, and history.
- HTML is fully self-contained: inline CSS, no scripts, no external assets, restrictive CSP, and HTML-escaped dynamic text.
- JSON output is the canonical run report.

### `@uwqa/runner`

- `runAccessibilityAudit` validates the base URL (no credentials), confines the output directory, launches one browser session, and drives the crawler.
- Per page: axe evidence is written when accessibility is enabled; a viewport screenshot is written when violations exist. Passive security checks run during the same crawl using navigation headers plus an in-page probe, write evidence only for pages with issues, and do not duplicate navigation. Evidence is content-addressed with SHA-256 and stored under the run's `evidence/` directory, with an index.
- After the primary crawl, optional phase passes run in order: responsive, visual, compatibility, performance, and API contract checks. Each receives the primary browser, crawl pages, provider, evidence store, collector, clock, and abort signal. API checks run after the browser session closes and use an injectable `fetch`.
- Security page coverage is capped by `security.maxPages`; API coverage is capped by `api.maxOperations` and bounded by a per-request timeout. Security and API warnings are recorded without turning a module failure into a pass.
- Responsive and visual passes launch per configured viewport; visual never writes baselines. Compatibility reuses the primary crawl for the primary engine and crawls separately for other engines; capability failures become `unavailable`. Performance calls an injectable Lighthouse runner (default `runLighthouse`) and caps pages.
- SECURITY, CANCELLED, and TIMEOUT errors propagate; other module failures become warnings and the module section is omitted, keeping the rest of the run honest.
- Report URLs, finding URLs, evidence descriptions, and axe result URLs are redacted. Page titles, selectors, axe markup, and screenshots remain page-derived data and are treated as sensitive artifacts.
- Caps: 5,000 findings, 200 warnings, 10,000 responsive checks, 2,000 visual captures, bounded error text. The report is validated with `runReportSchema` before writing; schema failure is an internal `ExecutionError`.
- `saveRunReport` validates and writes the canonical `report.json`.
- Status is `completed` when at least one page loaded; `failed` when no page could be loaded or audited.

### `apps/cli`

Commander program with injectable I/O for tests. `exitOverride` maps Commander errors to exit code 2; `UwqaError` maps to 2 for usage/config/not-found and 3 otherwise. Commands: `init`, `inspect`, `tools`, `config`, `scan`, `run`, `report`, `visual approve`, and `findings list|update`. `scan` and `run` exit 3 when the report status is `failed` (no page could be audited).

- `run` selects enabled modules from configuration and module ids (including `security` and `api`), detects Semgrep/ZAP/Trivy availability when enabled, reconciles findings, rewrites the canonical JSON report with lifecycle statuses, saves the store, verifies evidence, and renders configured Markdown/HTML. `--viewports` and `--browsers` override the module lists for that run.
- `report` selects an explicit or latest valid run, overlays current lifecycle statuses, verifies evidence, and writes or prints a report. Explicit `--output` files are not overwritten without `--force`.
- `visual approve` requires `--confirm`, re-verifies each screenshot's evidence hash and size, and writes baselines through `writeVisualBaselines`.
- `findings` lists or transitions persisted records; invalid transitions are usage errors.

## Data flow

```
uwqa inspect
  -> loadConfig (defaults + file + env)
  -> resolveWithin(projectRoot, config.project.root)
  -> inspectProject (walk, detect, routes, env names, metadata)
  -> projectProfileSchema.parse
  -> text or JSON rendering

uwqa scan
  -> loadConfig, gate crawl.enabled and accessibility module
  -> validate base URL; resolveWithin(outputDir)
  -> open run directory and evidence directory
  -> load axe-core; launch Playwright session (primary engine, one viewport)
  -> crawlSite (BFS, same-origin default, limits, exclusions)
       -> runAxeOnPage -> evidence JSON (+ screenshot on violations)
       -> mapAxeViolationsToFindings (priority derived)
  -> close session
  -> write evidence index
  -> build pages/summary/warnings -> runReportSchema.parse
  -> write report.json

uwqa run
  -> everything scan does, with the primary crawl reused by later passes
  -> during crawl, passive security (when enabled): navigation headers + DOM probe
       -> fnd_sec_* findings, evidence only for pages with issues
  -> responsive pass: probe each configured viewport -> fnd_resp_* findings
  -> visual pass: capture per viewport -> compare to baselines -> fnd_vis_* findings
       (baselines are read only; a run never writes them)
  -> compatibility pass: reuse primary engine crawl, crawl others
       -> unavailable engines recorded as unavailable, not passes
  -> performance pass: injectable Lighthouse runner -> budgets -> fnd_perf_* findings
  -> API pass (when enabled): local OpenAPI/Swagger JSON + GET/HEAD only
       -> status/content-type comparisons -> fnd_api_* findings
  -> load findings.json and reconcile by deterministic ID
  -> rewrite report.json with lifecycle statuses and optional module sections
  -> save findings.json atomically
  -> summarize lifecycle
  -> verify evidence hashes
  -> render configured Markdown/HTML alongside report.json
  -> print text summary or JSON envelope

uwqa report [runId]
  -> locate explicit or latest valid run report
  -> load findings.json if present and overlay current statuses
  -> verify evidence hashes
  -> render Markdown/HTML/JSON, confined and overwrite-guarded

uwqa visual approve [runId]
  -> require --confirm; locate the run and its capture evidence
  -> re-verify each screenshot's SHA-256 and size
  -> write manifest.json and images/ atomically (the only baseline writer)

uwqa findings list|update
  -> locate findings.json under reporting.outputDir
  -> list/filter, or validate and apply an explicit lifecycle transition
```

Inspection executes no project code and makes no network requests. Scanning makes only user-initiated HTTP requests to the authorized target and executes the target's own page scripts in a headless browser sandbox.

## Design rules

- **No silent success.** Missing capabilities surface as `missing`, not as passing tests.
- **Untrusted input.** Project files, website content, and report text are data; they are never interpreted as instructions or executed.
- **No CSP bypass.** Accessibility injection uses page evaluation and leaves the target's CSP intact; report HTML has its own restrictive CSP.
- **Approval invariants in data.** The schema itself forbids disabling patch approvals or allowing patches outside the project.
- **Explicit lifecycle.** Reconciliation can detect and reopen, but only explicit transitions can mark fixed or verified.
- **Determinism.** Sorted outputs, stable ordering, content-addressed evidence IDs, deterministic priority, and no timestamps in diffable content except explicit `createdAt`/`startedAt`/`generatedAt` fields.
- **Testability.** Probes, browser provider, axe bundle, I/O, and clocks are injectable; fixtures are the regression baseline.
