# Changelog

All notable changes are documented here. This project follows [Semantic Versioning](https://semver.org/).

## [0.5.0] - 2026-12-08

### Added

- `@uwqa/security`: passive header and loaded-DOM checks during the normal crawl for CSP (header or meta), HSTS, frame protection, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, HTTPS mixed content, and insecure form actions. Deterministic `fnd_sec_*` findings, sanitized page observations, and per-page coverage limits.
- `@uwqa/api`: JSON OpenAPI 3.x and Swagger 2.0 parsing, safe operation selection, and same-origin `GET`/`HEAD` contract checks with injectable `fetch`. Compares status codes (exact, class, and `default`) and content types; emits deterministic `fnd_api_*` findings.
- Detection-only Semgrep, ZAP, and Trivy status in security reports; the tools are probed for availability and never executed.
- Runner integration for `security` and `api` module options, passive checks during crawl, an API phase after the browser session closes, sanitized security/API evidence, warnings, and findings.
- Config sections and defaults for `security` (enabled, passive-only, authorization switches, allowed targets, page limit, tool detection) and `api` (enabled, spec path, operation limit, timeout).
- Markdown and HTML report sections for passive security (header states, mixed content, insecure forms, detection-only tools) and API contracts (coverage, skip reasons, operations, non-destructive scope notes).
- CLI wiring for security/API module gating, tool detection, summary lines, and an explicit warning when active scanning is requested but not implemented.
- Tests for security evaluations and reports, API parsing/selection/checks/findings, runner Phase 5 integration, CLI security runs, report rendering, and new configuration defaults.

### Changed

- Browser navigation now exposes response headers; crawler page records carry them so passive security checks reuse the existing navigation.
- API finding fingerprints include the observed HTTP status and content type, so distinct deviations on the same operation no longer collide.
- `runReportSchema` gains optional `security` and `api` sections without a schema version bump.
- Test suite expanded to 193 passing tests plus two skipped opt-in browser tests.
- Version bumped to `0.5.0` across packages.

### Security

- Passive security is the only implemented mode. `security.allowActiveScanning` requires at least one `allowedScanTargets` entry and only produces a warning; no active scanner, exploitation, or authentication testing runs.
- API checks refuse specs outside the project root, cap spec size at 2 MiB, and send no credentials, cookies, request bodies, or redirect-following requests. Path/required-parameter/authenticated/external operations are skipped and counted.
- Security and API evidence stores sanitized header states, resource/form URLs, and operation outcomes only; raw header values, form contents, and response bodies are not persisted.
- API and security errors are sanitized against target URLs; report URLs remain credential-redacted.
- Detection-only tool statuses are clearly labeled and never presented as scan results.

### Known limitations

- Passive security checks are heuristics over headers and loaded DOM, not a vulnerability assessment or security certification.
- Active security scanning is not implemented; Semgrep, ZAP, and Trivy are detection-only.
- API checks require local JSON specs and validate only status and content type for unauthenticated, unparameterized, same-origin GET/HEAD operations.
- Functional, UI, SEO, authentication, remediation, automated fix verification, and the MCP server remain later phases.

## [0.4.0] - 2026-12-08

### Added

- `@uwqa/performance`: optional, dynamically loaded Lighthouse execution with Chrome launching, normalized scores and core Web Vitals (LCP, CLS, TBT, FCP, Speed Index, total bytes), configurable budgets, and deterministic `fnd_perf_*` findings. Missing tooling raises `CapabilityError` and reports `unavailable`.
- `@uwqa/responsive`: in-page multi-viewport probes for horizontal overflow and viewport meta correctness, with `fnd_resp_*` findings at configured widths from 360 to 1440.
- `@uwqa/visual`: dependency-free PNG decoding and comparison (8-bit RGB/RGBA, `node:zlib`), a SHA/size-verified baseline manifest, atomic baseline writes, and `fnd_vis_*` mismatch findings. Runs never write baselines.
- `@uwqa/compatibility`: cross-browser crawl per engine with `fnd_comp_*` findings; missing engines are recorded as `unavailable`.
- Runner phase passes after the primary crawl, module options (`accessibility`, browser engine, viewports, budgets), and optional `performance`, `responsive`, `visual`, and `compatibility` report sections.
- `uwqa visual approve [runId] --confirm` command: the only path that writes visual baselines, after re-verifying screenshot hashes and sizes.
- `uwqa run` flags for module selection, `--viewports`, and `--browsers`; Markdown and HTML reports render performance, responsive, visual, and compatibility sections with dynamic scope statements.
- Config sections and defaults for `performance`, `responsive`, `visual`, `compatibility`, and six documented viewports.
- Tests for performance budgets, responsive probes, PNG comparison and baselines, runner phase passes, rendering, and CLI approval/unavailability flows.
- Agent Skill references updated for multi-module audits, reporting, safety, and architecture.

### Changed

- Report limitations are now conditional: reports describe the viewports, engines, budgets, and baselines actually used instead of a fixed single-viewport statement.
- `uwqa run` JSON output remains the `{ report, lifecycle, findingStore, artifacts }` envelope; the report gains optional module sections without a schema version bump.
- Test suite expanded to 170 passing tests plus two skipped opt-in browser tests.
- Version bumped to `0.4.0` across packages.

### Security

- Visual baselines are updated only by `uwqa visual approve --confirm`; runs and `--yes` cannot change them.
- Lighthouse is optional and never installed automatically; its raw report is not persisted, only sanitized scores, metrics, and budget outcomes.
- Compatibility and performance capability gaps are reported as `unavailable`, never as passes.
- Evidence, including responsive and visual captures, stays content-addressed, path-confined, and subject to integrity verification.

### Known limitations

- Performance uses lab Lighthouse measurements only; no field data or CI variance controls.
- Responsive checks cover layout overflow and viewport meta only, not touch or device-specific behavior.
- Visual comparison is limited to non-interlaced 8-bit RGB/RGBA PNGs and can be noisy across fonts and antialiasing.
- Cross-browser coverage depends on installed engines; interactive and authenticated flows remain out of scope.
- No authentication, verification runs for `fixed`/`verified`, remediation, or MCP server yet.

## [0.3.0] - 2026-12-08

### Added

- `@uwqa/evidence`: content-addressed evidence store (`<sha256>.<ext>`), deterministic evidence IDs, per-run `evidence/index.json`, and integrity verification covering missing, unreadable, hash-mismatched, size-mismatched, unsafe-path, and hashless artifacts.
- `@uwqa/findings`: persistent `findings.json` store with atomic writes, deterministic reconciliation, five-state lifecycle (`open`, `confirmed`, `false-positive`, `fixed`, `verified`), explicit transition rules and history, occurrence counts, and reopening when a resolved finding recurs.
- `@uwqa/reporting`: Markdown, self-contained HTML, and canonical JSON renderers with severity, priority, and lifecycle dashboards; findings include status, occurrences, reproduction steps, linked evidence, and history; evidence tables include SHA-256, size, and integrity status.
- Severity/confidence priority model (`P0`–`P4`) and `summary.byPriority` in run reports.
- `uwqa run` command that audits, reconciles findings, saves the store, verifies evidence, and renders configured report formats.
- `uwqa report [runId]` command with latest-run selection, Markdown/HTML/JSON output, stdout mode, and overwrite protection.
- `uwqa findings list` and `uwqa findings update` commands for explicit lifecycle triage.
- Unit tests for evidence, lifecycle, and rendering, plus CLI tests covering run artifacts, lifecycle across reruns, failed runs, report selection and guards, evidence tampering, and findings triage.
- Agent Skill reporting reference and updated skill, README, architecture, security, and roadmap documentation.

### Changed

- `@uwqa/runner` now writes an evidence index, includes priorities in findings and summaries, and writes the canonical report through a validated `saveRunReport`.
- Report artifacts use content-hash filenames instead of `-axe`/`-screenshot` suffixes; the run directory also contains `report.md` and `report.html` when configured.
- Test suite expanded to 130 passing tests plus two skipped opt-in browser tests.
- Version bumped to `0.3.0`.

### Security

- HTML reports are self-contained with a restrictive CSP, no scripts, and no external assets; Markdown and HTML escape all dynamic page and tool text.
- Evidence paths are confined to the project root, references are re-hashed, and integrity failures are surfaced as warnings.
- Lifecycle changes are explicit user actions; reconciliation cannot auto-mark a finding fixed or verified, and missing findings are never treated as passes.
- Report files honor path confinement and require `--force` to overwrite an explicit output file.

### Known limitations

- Accessibility scanning covers one viewport per run and axe-core's automated rules only; it is not WCAG certification.
- No authentication, cookies, or session support; link-based crawling does not interact with forms or client-side state.
- No automated verification run for `fixed`/`verified` transitions; statuses reflect user-recorded judgment.
- Other test modules, remediation, and the MCP server remain later phases.

## [0.2.0] - 2026-12-08

### Added

- `@uwqa/browser`: testable browser/page abstraction and lazy Playwright Chromium provider with capability errors when the library or browser is missing.
- `@uwqa/crawler`: bounded breadth-first crawl with URL normalization, same-origin defaults, external-domain allowlist, glob exclusions, redirect scope enforcement, cancellation, and per-page error capture.
- `@uwqa/accessibility`: axe-core bundle loading, CSP-preserving injection, Zod-validated results, and deterministic violation-to-finding mapping.
- `@uwqa/runner`: audit orchestration, content-addressed evidence store (axe JSON, violation screenshots), URL/secret redaction, warning/finding caps, and schema-validated `report.json`.
- `uwqa scan` command with viewport selection, crawl limits, text/JSON output, and exit code `3` when no page could be audited.
- Run report schema (`schemaVersion: 1`) covering crawl limits, page accessibility results, findings, evidence, and warnings.
- Opt-in real-browser integration test (`UWQA_BROWSER_TESTS=1`) against a local site with a strict CSP.
- Agent Skill scanning reference and updated safety/architecture/roadmap/security documentation.

### Changed

- Test suite expanded to 105 passing tests plus one skipped opt-in browser test.
- Version bumped to `0.2.0`.

### Security

- Scan rejects credentialed base URLs, confines output to the project root, redacts secret query values from reports/findings/evidence, and does not bypass page CSP.
- Scanning remains passive and authorized-target only; no authentication, active security scanning, or load testing.

### Known limitations

- Accessibility scanning covers one viewport per run and axe-core's automated rules only; it is not WCAG certification.
- No authentication, cookies, or session support; link-based crawling does not interact with forms or client-side state.
- No Markdown/HTML report renderers, other test modules, remediation, or MCP server yet.

## [0.1.0] - 2026-12-08

### Added

- pnpm monorepo with strict TypeScript project references and Node 22 engine requirement.
- `@uwqa/shared`: typed error hierarchy, abortable timeouts, secret redaction, path confinement, ID helpers.
- `@uwqa/schemas`: Zod contracts for configuration, project profiles, tool status, findings, and evidence, including approval invariants.
- `@uwqa/config`: defaults, deep merge, legacy migration, validation, file loading, and environment overrides.
- `@uwqa/providers`: descriptors for ten external QA tools with framework-agnostic, shell-free detection.
- `@uwqa/project-detector`: static framework, route-hint, environment-variable-name, and metadata discovery with explicit incompleteness warnings.
- `@uwqa/core`: Pino logger with redaction and a timeout-aware stage pipeline.
- `uwqa` CLI: `init`, `inspect`, `tools`, and `config` commands with stable exit codes.
- Agent Skill `skills/universal-web-qa` with architecture, project-discovery, and safety references.
- Fixtures for Next.js, static, and unknown projects; 75 unit, integration, and skill tests.
- Documentation: README, architecture, roadmap, security model, third-party licenses, CI workflow.

### Known limitations

- Static project inspection only; no browser automation, test execution, or reporting yet.
- Tool detection never installs or runs tools.
- Windows `.bat`/`.cmd` launchers report as missing because they require a shell.
