# Roadmap

Every phase must leave the repository buildable, type-checked, and tested. Features are only marked complete when implemented and covered by tests.

## Phase 1 — Foundation (complete)

- [x] pnpm monorepo with strict TypeScript project references
- [x] Shared primitives: errors, timeouts, redaction, path confinement, IDs
- [x] Zod schemas: config, project profile, tool status, findings, evidence
- [x] Config defaults, merge, migration (v0 → v1), validation, loading, env overrides
- [x] Pino logger with redaction
- [x] Stage pipeline with timeouts, cancellation, and events
- [x] External tool descriptors and safe, injectable detection (10 tools)
- [x] Static project detection: framework, routes, env names, metadata
- [x] CLI skeleton: `init`, `inspect`, `tools`, `config`
- [x] Agent Skill with progressive-disclosure references
- [x] Unit, integration, and skill tests (75 passing)
- [x] Fixtures for Next.js, static, and unknown projects
- [x] CI workflow, documentation, licensing

## Phase 2 — Scanning foundation (accessibility slice complete)

- [x] Browser automation provider (Playwright) with graceful capability degradation
- [ ] Local site server / base URL health checks (base URL reachability is implied by the first crawl page; no server management)
- [x] Crawler producing a bounded page inventory and violation screenshots
- [x] Accessibility checks (axe-core) with evidence capture
- [ ] HTML/SEO static checks (html-validate, metadata inspection)
- [x] Structured run artifacts (JSON) validated by schemas

## Phase 3 — Findings and reporting (complete)

- [x] Finding lifecycle: open, confirmed, false-positive, fixed, verified
- [x] Evidence store with content hashes, per-run index, integrity verification, and reproducible finding steps
- [x] Report renderers: Markdown, HTML, JSON
- [x] Severity/priority model and summary dashboards
- [x] CLI `run` and `report` commands, plus `findings list|update` for explicit triage

## Phase 4 — Performance, responsive, visual (complete)

- [x] Lighthouse integration with configurable budgets (optional, injected; missing tooling reports `unavailable`)
- [x] Multi-viewport responsive checks (6 configured viewports, 360–1440)
- [x] Visual regression with explicit, approval-gated baseline updates (`uwqa visual approve --confirm`)
- [x] Cross-browser matrix support (Chromium/Firefox/WebKit; missing engines report `unavailable`)

## Phase 5 — Security and API (passive checks complete; active scanning not implemented)

- [x] Passive security checks by default (response headers plus DOM probe during crawl)
- [ ] Active scanning behind separate authorization and scope limits (configuration switch exists; no scanner is implemented or executed)
- [x] API contract checks (JSON OpenAPI 3.x / Swagger 2.0) with same-origin GET/HEAD requests only
- [x] Detection-only integrations for Semgrep, ZAP, Trivy

## Phase 6 — Remediation workflow

- [ ] Diagnosis with root-cause hypotheses and linked evidence
- [ ] Patch proposals confined to the project root
- [ ] Mandatory human approval before any file modification
- [ ] Verification runs and regression comparison
- [ ] Never weaken security or accessibility to make tests pass

## Phase 7 — MCP server and skill maturity

- [ ] MCP server exposing plan/run/report/fix tools
- [ ] Skill workflows for each testing module
- [ ] Load/stress testing (k6) behind explicit authorization
- [ ] Distribution: npm packages, skill packaging, docs site

## Known limitations (Phase 5)

- Accessibility scans check each page at one viewport per run and axe-core's automated rules only; `incomplete` results need manual review and a scan is not WCAG certification.
- No authentication, cookies, or session support; credentialed base URLs are rejected.
- Crawling is link-based and passive. It does not interact with forms, menus, or client-side state transitions.
- Pages that fail to load or cannot be audited are reported as failed, never passed.
- Browser installation is manual (`pnpm exec playwright install chromium|firefox|webkit`); missing browsers produce capability errors or `unavailable` engine status.
- Project detection remains static heuristics; route inventories are explicitly incomplete.
- `uwqa tools` reports availability but never installs or runs external tools.
- Finding lifecycle transitions are explicit CLI actions; there is no automatic verification run, so `fixed` and `verified` reflect user-recorded judgment, not an automated regression proof.
- Markdown and HTML are renderings of the canonical JSON report; there is no historical trend database beyond the current finding store and per-run artifacts.
- Performance uses lab Lighthouse measurements only; field data, throttled profiles beyond Lighthouse defaults, and CI variance controls are not provided.
- Responsive checks cover layout overflow and the viewport meta tag at configured widths; they do not test touch, gestures, or device-specific behavior.
- Visual regression compares 8-bit RGB/RGBA non-interlaced PNGs with a tolerance; fonts, antialiasing, and animated content can cause noise, and baselines are updated only by explicit approval.
- Cross-browser coverage is bounded by installed engines; unavailable engines are recorded as unavailable, never as passes. Interactive or authenticated flows are still out of scope.
- Security checks are passive only: header presence/effectiveness heuristics and loaded-DOM observations. They do not detect every header misconfiguration, verify policy effectiveness, test authentication/authorization, or run active scanners such as ZAP. Findings are not a security certification.
- Mixed content and insecure form observations are capped per page; security evidence is written only when issues are found. Pages beyond `security.maxPages` are reported as truncated.
- Active security scanning is not implemented. `allowActiveScanning` only validates that authorized targets are listed, and a run warns that passive checks were performed instead.
- Semgrep, ZAP, and Trivy integration is detection-only. The tools are never executed, and their results are never included.
- API checks require a local JSON OpenAPI 3.x or Swagger 2.0 spec. YAML, remote specs, and specs outside the project root are refused. Only same-origin GET/HEAD operations without path parameters, required parameters, authentication, or request bodies are checked; status and content type are compared, not response bodies or schemas.
- API coverage can be zero for heavily authenticated or parameterized specs; this is reported as partial with a zero-coverage warning, not as a pass.
- SEO, functional checks, remediation, and MCP workflows remain later phases.
- Windows `.bat`/`.cmd` launchers cannot be probed without a shell and report as `missing`.
