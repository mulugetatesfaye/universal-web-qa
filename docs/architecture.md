# Architecture

Universal Web QA is a pnpm workspace of small, independently buildable TypeScript packages. Dependencies point downward only; nothing depends on the CLI.

```
apps/cli
  ├─> packages/config ─> packages/schemas ─> packages/shared
  ├─> packages/project-detector ─> packages/schemas, packages/shared
  ├─> packages/providers ─> packages/schemas, packages/shared
  ├─> packages/core ─> packages/shared
  └─> packages/runner
        ├─> packages/accessibility ─> packages/browser, packages/schemas, packages/shared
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
- `findings` / `evidence` — finding and evidence contracts with bounded text, IDs, and severities.
- `run` — `schemaVersion: 1` run report: crawl limits, page reports, accessibility counts, findings, evidence, warnings.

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

- `BrowserProvider` launches a `BrowserSession` with a viewport; `BrowserPage` exposes navigate, title, in-page evaluate, script injection, screenshot, and close.
- `createPlaywrightBrowserProvider` lazily imports Playwright, launches headless Chromium, and preserves the page's CSP.
- Missing Playwright or Chromium raises a `CapabilityError` with the install command instead of crashing.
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
- Maps violations to findings: impact → severity, deterministic IDs, truncated descriptions/recommendations, evidence references, `remediation.available: false`.
- Automated findings are high confidence but not a manual review or compliance claim.

### `@uwqa/runner`

- `runAccessibilityAudit` validates the base URL (no credentials), confines the output directory, launches one browser session, and drives the crawler.
- Per page: axe evidence is always written; a viewport screenshot is written when violations exist. Evidence is content-addressed with SHA-256 and project-relative POSIX paths.
- Report URLs, finding URLs, evidence descriptions, and axe result URLs are redacted. Page titles, selectors, axe markup, and screenshots remain page-derived data and are treated as sensitive artifacts.
- Caps: 5,000 findings, 200 warnings, bounded error text. The report is validated with `runReportSchema` before writing; schema failure is an internal `ExecutionError`.
- Status is `completed` when at least one page loaded; `failed` when no page could be loaded or audited.

### `apps/cli`

Commander program with injectable I/O for tests. `exitOverride` maps Commander errors to exit code 2; `UwqaError` maps to 2 for usage/config/not-found and 3 otherwise. Commands: `init`, `inspect`, `tools`, `config`, `scan`. `scan` exits 3 when the report status is `failed` (no page could be audited).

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
  -> load axe-core; launch Chromium session (one viewport)
  -> crawlSite (BFS, same-origin default, limits, exclusions)
       -> runAxeOnPage -> evidence JSON (+ screenshot on violations)
       -> mapAxeViolationsToFindings
  -> close session
  -> build pages/summary/warnings -> runReportSchema.parse
  -> write report.json
```

Inspection executes no project code and makes no network requests. Scanning makes only user-initiated HTTP requests to the authorized target and executes the target's own page scripts in a headless browser sandbox.

## Design rules

- **No silent success.** Missing capabilities surface as `missing`, not as passing tests.
- **Untrusted input.** Project files and website content are data; they are never interpreted as instructions.
- **No CSP bypass.** Accessibility injection uses page evaluation and leaves the target's CSP intact.
- **Approval invariants in data.** The schema itself forbids disabling patch approvals or allowing patches outside the project.
- **Determinism.** Sorted outputs, stable ordering, content-addressed evidence IDs, no timestamps in diffable content except explicit `createdAt`/`startedAt` fields.
- **Testability.** Probes, browser provider, axe bundle, I/O, and clocks are injectable; fixtures are the regression baseline.
