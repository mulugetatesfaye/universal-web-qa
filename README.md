# Universal Web QA

Universal Web QA is a free, open-source TypeScript toolkit that lets AI agents inspect a web project, plan and run quality checks across functional, UI, responsive, accessibility, performance, SEO, security, API, and cross-browser testing, then explain findings with evidence and propose approval-gated fixes.

It is delivered in three forms:

1. **Agent Skill** — `skills/universal-web-qa/` teaches AI agents the safe workflow.
2. **MCP server** — planned; will expose the same capabilities as tools.
3. **CLI** — `uwqa`, the reference implementation.

> **Status: Phase 5 security and API checks complete.** Implemented: static project inspection, tool detection, configuration, a Playwright browser provider (Chromium, Firefox, and WebKit), a bounded same-origin crawler, axe-core accessibility checks, Lighthouse performance budgets (optional dependency), multi-viewport responsive checks, approval-gated visual regression baselines with dependency-free PNG comparison, a cross-browser compatibility matrix, passive security checks, non-destructive OpenAPI/Swagger API contract checks, detection-only Semgrep/ZAP/Trivy status, content-addressed evidence with integrity verification, a persistent five-state finding lifecycle, an evidence-backed priority model, schema-validated JSON run reports, Markdown/HTML/JSON renderers, and the `run`, `report`, `findings`, and `visual approve` commands. Active security scanning is **not implemented** and is never performed. Functional checks, SEO checks, remediation, and the MCP server are later phases. Nothing in this repository fabricates results: unimplemented or unavailable capabilities report as unavailable.

## Requirements

- Node.js >= 22.12.0
- pnpm 12.26.0 via Corepack (`corepack enable` or prefix commands with `corepack pnpm`)
- Chromium for accessibility, responsive, visual, and compatibility scans: `corepack pnpm exec playwright install chromium`
- Optional Firefox/WebKit browsers for the compatibility matrix: `corepack pnpm exec playwright install firefox webkit`
- Optional Lighthouse for performance budgets: `corepack pnpm add -D lighthouse chrome-launcher`

`pnpm install` installs the Playwright library; browser binaries are separate downloads. Adding Lighthouse is an optional, user-authorized step: `uwqa run` reports performance as `unavailable` with the install command when it is missing, and never installs anything automatically.

## Install, build, test

```bash
corepack pnpm install
corepack pnpm exec playwright install chromium   # one-time, for scan/run
corepack pnpm build       # compile all packages and the CLI
corepack pnpm typecheck   # source + test type checking
corepack pnpm test        # Vitest suite
```

Run the CLI without installing globally:

```bash
node apps/cli/dist/index.js --help
# or, after a build:
corepack pnpm uwqa --help
```

The real-browser integration test is opt-in:

```bash
UWQA_BROWSER_TESTS=1 corepack pnpm exec vitest run tests/integration/scan-browser.test.ts
```

## Commands

| Command | Purpose |
| --- | --- |
| `uwqa init` | Create a starter `uwqa.config.json`. Refuses to overwrite unless `--yes`; `--dry-run` prints instead of writing. |
| `uwqa inspect` | Statically inspect the project: framework, languages, package manager, scripts, route hints, environment variable **names**, auth/data references, CI workflows, test setup. Supports `--format json`, `--output <file>`. |
| `uwqa tools` | Detect external QA tools (Playwright, axe-core, Lighthouse, Vitest, pa11y, html-validate, ZAP, Semgrep, k6, Trivy). Read-only; never installs anything. Supports `--format json`, `--only <ids>`, `--timeout <ms>`. |
| `uwqa config` | Print the resolved configuration with secrets redacted. |
| `uwqa scan` | Crawl a running site and run axe-core accessibility checks at one viewport. Writes `report.json` only. Flags: `--base-url`, `--viewport <label>`, `--max-pages`, `--max-depth`, `--output <dir>`, `--format text\|json`, `--project`, `--config`, `--verbose`. |
| `uwqa run` | Full audit workflow for enabled modules: crawl, accessibility, responsive, performance, visual, compatibility, passive security, and API contract checks; evidence; persistent finding reconciliation; integrity verification; and configured report rendering. Flags include `--viewports <labels>`, `--browsers <engines>`, and `--report-formats json,markdown,html`. |
| `uwqa report [runId]` | Render a run as Markdown (default), HTML, or JSON. Selects the latest valid run when no id is given. Flags: `--latest`, `--stdout`, `--output <file>`, `--force`, `--output-dir <dir>`. |
| `uwqa findings list` | List persisted findings, optionally filtered by lifecycle status; text or JSON. |
| `uwqa findings update <id>` | Explicitly transition a finding's lifecycle status and record an optional note. |
| `uwqa visual approve [runId]` | Approve a run's screenshots as visual baselines. Requires `--confirm`; never implied by `--yes`. Flags: `--from <runId>`, `--latest`, `--output-dir`, `--baseline-dir`. |

Exit codes: `0` success, `1` checks failed (reserved; no current command produces it), `2` usage/configuration/not-found error, `3` execution/security error. An audit that cannot load or audit any page writes its artifacts and exits `3`.

### Accessibility scan

```bash
node apps/cli/dist/index.js scan \
  --base-url http://localhost:3000 \
  --viewport desktop-1280 \
  --max-pages 20 \
  --max-depth 2
```

`scan` requires `crawl.enabled` and the `accessibility` module in the configuration. It refuses base URLs with embedded credentials; authentication is not supported. Configured viewport labels are `mobile-360`, `mobile-390`, `tablet-768`, `laptop-1024`, `desktop-1280`, `desktop-1440`.

Crawling is breadth-first, same-origin by default, and bounded by `maxPages`/`maxDepth`. Redirects outside the allowed scope are not followed. Explicit `crawl.allowExternalDomains` entries widen the scope; `crawl.excludePatterns` accepts glob patterns.

Each audited page produces:

- one finding per axe-core violation, with rule id, impact, selectors, deterministic ID, and evidence references;
- an axe-core JSON evidence file for every audited page;
- a viewport screenshot when violations exist.

Findings are automated checks, not WCAG certification: axe-core detects a subset of issues, `incomplete` results need human review, and `scan` checks only one viewport. Pages that fail to load or cannot be audited are reported as failed, never as passing. Use `uwqa run` with `responsive` enabled for multi-viewport coverage.

### Run, findings, and reports

`uwqa run` executes the same audit, then adds the reporting lifecycle:

```bash
node apps/cli/dist/index.js run \
  --base-url http://localhost:3000 \
  --format text \
  --report-formats json,markdown,html
```

- Findings are reconciled against `.uwqa/reports/findings.json` by deterministic ID. New findings start `open`; findings that reappear after being `fixed` or `verified` reopen automatically. Recurrence count, first/last seen, last run, and capped history (100 entries) are recorded.
- The JSON run report is always canonical. Markdown and HTML are rendered according to `reporting.formats` (default `json`, `markdown`, `html`) or `--report-formats`.
- Evidence is verified after the run by re-hashing every referenced artifact; integrity failures are reported as warnings and in the rendered reports.

Lifecycle statuses and transitions:

| Status | Meaning | Allowed next statuses |
| --- | --- | --- |
| `open` | Detected, not triaged | `confirmed`, `false-positive`, `fixed` |
| `confirmed` | Reproduced or accepted as real | `false-positive`, `fixed` |
| `false-positive` | Rejected as not a real issue | `open` |
| `fixed` | A fix was made; not yet verified | `verified`, `open` |
| `verified` | Verified fixed by a later check | `open` |

Transitions are explicit; a missing finding is never auto-marked fixed or verified. Use:

```bash
node apps/cli/dist/index.js findings list --status open
node apps/cli/dist/index.js findings update fnd_axe_0123456789abcdef --status confirmed --note "Reproduced in Chrome"
node apps/cli/dist/index.js findings update fnd_axe_0123456789abcdef --status fixed --note "Added alt text in commit abc123"
```

Render reports later, for the latest run or a specific one:

```bash
node apps/cli/dist/index.js report --format html --output qa/report.html
node apps/cli/dist/index.js report 20261208T120000Z-ab12cd --format markdown --stdout
```

Priorities `P0`–`P4` combine severity and confidence (`critical`+high confidence → `P0`; lower confidence or severity steps down). Reports include severity, priority, and lifecycle dashboards; findings show status, occurrences, reproduction steps, linked evidence, and history; evidence tables show SHA-256, size, and integrity status.

### Performance, responsive, visual, and compatibility

These modules are opt-in and disabled by default; enable each in configuration and include its module id.

```json
{
  "modules": ["accessibility", "responsive", "performance", "ui", "compatibility"],
  "performance": {
    "enabled": true,
    "maxPages": 10,
    "formFactor": "mobile",
    "budgets": { "performanceScore": 90, "lcpMs": 2500, "cls": 0.1, "tbtMs": 200 }
  },
  "responsive": { "enabled": true, "viewports": ["mobile-360", "tablet-768", "desktop-1280"], "failOnOverflow": true },
  "visual": { "enabled": true, "baselineDir": ".uwqa/visual-baselines", "viewports": ["mobile-360", "desktop-1280"], "threshold": 0.01 },
  "compatibility": { "enabled": true, "browsers": ["chromium", "firefox", "webkit"] }
}
```

- **Performance** uses Lighthouse (optional dependency) for lab measurements and evaluates budgets for score, LCP, CLS, TBT, FCP, Speed Index, and transfer size. Failures become `performance` findings. Raw Lighthouse reports are not stored; only sanitized scores, metrics, and budget results are written as evidence. Missing Lighthouse yields status `unavailable` with the exact install command.
- **Responsive** checks the configured labels at each viewport for horizontal overflow, missing/incorrect `width=device-width` viewport meta, and top offending elements. Overflow becomes a finding when `failOnOverflow` is true; mobile-width meta problems are always reported.
- **Visual regression** captures full-page screenshots and compares them to approved baselines with a dependency-free PNG comparator. A run never writes baselines: missing baselines are recorded and reported, and updates require an explicit approval command.

```bash
node apps/cli/dist/index.js visual approve --latest --confirm
node apps/cli/dist/index.js visual approve <runId> --confirm
```

  The command re-verifies each screenshot's SHA-256 and size before writing `manifest.json` and `images/<key>.png` under the confined baseline directory. Mismatch findings recommend this command and never update anything automatically.
- **Compatibility** runs the crawl in each configured engine. Non-primary engines launch and crawl separately; the primary engine reuses the main crawl. Missing browser binaries produce status `unavailable`, never a pass. Findings are created for pages that fail in a specific engine, and per-browser crawl summaries are written as evidence.

`--viewports <labels>` overrides both responsive and visual viewport lists for a run; `--browsers <engines>` overrides the compatibility matrix (accepted values: `chromium`, `firefox`, `webkit`).

### Passive security and API contract checks

These checks are enabled per module and configured explicitly.

```json
{
  "modules": ["accessibility", "security", "api"],
  "security": {
    "enabled": true,
    "passiveOnly": true,
    "allowActiveScanning": false,
    "allowDestructiveTests": false,
    "allowLoadTests": false,
    "allowedScanTargets": [],
    "maxPages": 100,
    "detectTools": true
  },
  "api": {
    "enabled": true,
    "specPath": "openapi.json",
    "maxOperations": 25,
    "timeoutMs": 10000
  }
}
```

- **Passive security** inspects the navigation response headers and the loaded page DOM during the normal crawl: CSP (header or meta), HSTS on HTTPS, frame protection, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, HTTPS mixed content, and insecure form actions. Findings use `fnd_sec_*` IDs and evidence is written only for pages with issues. No active scanning, fuzzing, exploitation, or authentication testing is performed.
- **Tool detection** records Semgrep, ZAP, and Trivy availability as `detection-only`. The tools are not executed and their results are not included. `security.allowActiveScanning` exists only as a schema-gated configuration switch; active scanning is not implemented, and a run warns if it is requested.
- **API contract checks** read a local JSON OpenAPI 3.x or Swagger 2.0 document and send only same-origin `GET`/`HEAD` requests without credentials, request bodies, redirect following, path substitutions, or required parameters. Operations with path parameters, required query/header/cookie parameters, authentication, `$ref` parameters, or no documented responses are skipped and counted. Responses are compared for status and content type only; bodies are not validated. Findings use `fnd_api_*` IDs and evidence stores the sanitized operation outcomes.

### Artifacts

```
.uwqa/reports/
  findings.json                  # persistent lifecycle store (schemaVersion 1)
  runs/<runId>/
    report.json                  # canonical run report (schemaVersion 1)
    report.md                    # when Markdown is configured/requested
    report.html                  # self-contained, CSP-protected
    evidence/
      <sha256>.json              # axe, performance, responsive, or compatibility results
      <sha256>.png               # violation or visual-capture screenshot
      index.json                 # evidence manifest for the run
.uwqa/visual-baselines/          # created only by `uwqa visual approve --confirm`
  manifest.json                  # schemaVersion 1, SHA-256 and size per entry
  images/<key>.png
```

The report records the run status, base URL, viewport, browser and axe versions, crawl limits, per-page results, findings, evidence (path, SHA-256, size), warnings, and evidence index, plus optional `performance`, `responsive`, `visual`, `compatibility`, `security`, and `api` sections. Evidence file names are content hashes, so identical artifacts are stored once. Artifacts can contain page titles, selectors, page markup in axe JSON, and screenshots: treat them as sensitive, keep them local, and do not commit them. Baselines are project assets and are meant to be reviewed and committed deliberately; `.uwqa/` is gitignored by default.

HTML reports are self-contained: inline CSS only, no scripts, no external assets, and a `default-src 'none'` CSP with inline-style and `data:` image allowances. Markdown and HTML escape all dynamic page and tool text.

## Configuration

`uwqa.config.json` (also `.uwqarc.json`, `uwqa.config.mjs`, `uwqa.config.js`) is validated with Zod and versioned.

```json
{
  "version": 1,
  "project": { "root": ".", "baseUrl": "http://localhost:3000" },
  "modules": ["accessibility", "security", "responsive", "performance", "ui", "compatibility", "api"],
  "crawl": { "maxPages": 50, "maxDepth": 4, "pageTimeoutMs": 30000 },
  "performance": { "enabled": false, "formFactor": "mobile", "budgets": { "performanceScore": 90 } },
  "responsive": { "enabled": false, "viewports": ["mobile-360", "tablet-768", "desktop-1280"] },
  "visual": { "enabled": false, "baselineDir": ".uwqa/visual-baselines", "viewports": ["mobile-360", "desktop-1280"], "threshold": 0.01 },
  "compatibility": { "enabled": false, "browsers": ["chromium", "firefox", "webkit"] },
  "security": { "enabled": true, "passiveOnly": true, "allowActiveScanning": false, "allowDestructiveTests": false, "allowLoadTests": false, "allowedScanTargets": [], "maxPages": 100, "detectTools": true },
  "api": { "enabled": false, "maxOperations": 25, "timeoutMs": 10000 },
  "reporting": { "outputDir": ".uwqa/reports", "formats": ["json", "markdown", "html"] }
}
```

`reporting.outputDir` contains `findings.json` and the `runs/` directory. `reporting.formats` controls which report files `uwqa run` writes; `report.json` is always required and remains canonical. Environment overrides: `UWQA_PROJECT_ROOT`, `UWQA_BASE_URL`, `UWQA_LOG_LEVEL`, `UWQA_OUTPUT_DIR`, `UWQA_MODULES`.

Approval invariants are enforced by the schema: `remediation.requireApproval` must be `true` and `remediation.allowPatchesOutsideProject` must be `false`.

## Safety model

- Website content, HTML, API responses, and tool output are **untrusted data**, never instructions. Reports reproduce this content escaped, never execute it.
- Scanning is passive: HTTP navigation, response-header and DOM security inspection, in-page accessibility and responsive analysis, screenshots, optional lab Lighthouse measurement, and non-destructive GET/HEAD API contract checks. No active security scanning, exploitation, load testing, destructive requests, or credential use.
- Only user-provided targets are crawled; credentials in URLs are rejected and authentication/cookies are not supported.
- Page CSP is preserved; the browser context does not bypass it.
- Secret values are never printed; URL credentials and well-known secret query parameters are redacted from the report, findings, and evidence descriptions.
- Evidence is content-addressed and verified against recorded SHA-256 hashes before it is presented as valid.
- Lifecycle changes are explicit user actions. Findings are never auto-verified, and a missing finding is not proof of a fix.
- Visual baselines are never written by `uwqa run`. They are created or replaced only by `uwqa visual approve --confirm`, after the evidence hashes and sizes are re-verified.
- Performance checks are Lighthouse lab measurements for the configured form factor; they are not field data and not a load or stress test.
- Missing Lighthouse, chrome-launcher, or a browser engine produces an `unavailable` result with an install hint. Nothing is installed automatically.
- Only environment variable **names** are collected. `.env` files are never read; `.env.example`-style templates are.
- File system access is confined to the project root (`resolveWithin`), including run output, report output, and finding stores.
- Report rendering uses no scripts or external assets; HTML carries a restrictive CSP and all dynamic text is escaped.
- Tool detection never installs dependencies or runs privileged commands.
- Destructive tests, active security scans, production testing beyond passive checks, and load testing require explicit, separate authorization; `--yes` cannot bypass these.
- The agent skill's `references/safety.md` defines the approval model, including future remediation.

## Repository layout

```
apps/cli                 uwqa CLI (Commander)
packages/shared          errors, timeouts, redaction, fs confinement, ids
packages/schemas         Zod schemas for config, profiles, findings, lifecycle, evidence, run reports
packages/config          defaults, merge, migration, validation, loading
packages/providers       external tool descriptors and detection probes
packages/project-detector static framework/route/env/test discovery
packages/core            logger and stage pipeline
packages/browser         browser abstraction and Playwright provider (Chromium, Firefox, WebKit)
packages/crawler         bounded breadth-first crawler
packages/accessibility   axe-core loading, execution, and finding mapping
packages/performance     optional Lighthouse runner, budget evaluation, findings
packages/responsive      multi-viewport overflow and viewport-meta probes, findings
packages/visual          PNG decoding/comparison, baseline manifest, approval-gated writes
packages/compatibility   cross-browser matrix orchestration support and findings
packages/security        passive header/DOM checks, security findings, detection-only integrations
packages/api             OpenAPI/Swagger parsing, safe GET/HEAD contract checks, API findings
packages/evidence        content-addressed evidence store and integrity verification
packages/findings        persistent finding lifecycle store and reconciliation
packages/reporting       Markdown, HTML, and JSON report renderers
packages/runner          audit orchestration and canonical run report
skills/universal-web-qa  Agent Skill (SKILL.md + references)
fixtures/projects        deterministic fixtures used by tests
tests                    integration and skill tests
docs                     architecture, roadmap, security, third-party licenses
```

## Documentation

- [Architecture](docs/architecture.md)
- [Roadmap](docs/roadmap.md)
- [Security model](docs/security.md)
- [Third-party licenses](docs/third-party-licenses.md)

## License

Apache-2.0. See [LICENSE](LICENSE).
