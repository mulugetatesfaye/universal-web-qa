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

## Phase 2 — Scanning foundation

- [ ] Browser automation provider (Playwright) with graceful capability degradation
- [ ] Local site server / base URL health checks
- [ ] Crawler producing a bounded page inventory and screenshots
- [ ] Accessibility checks (axe-core) with evidence capture
- [ ] HTML/SEO static checks (html-validate, metadata inspection)
- [ ] Structured run artifacts (JSON) validated by schemas

## Phase 3 — Findings and reporting

- [ ] Finding lifecycle: open, confirmed, false-positive, fixed, verified
- [ ] Evidence store with hashes and reproducible steps
- [ ] Report renderers: Markdown, HTML, JSON
- [ ] Severity/priority model and summary dashboards
- [ ] CLI `run` and `report` commands

## Phase 4 — Performance, responsive, visual

- [ ] Lighthouse integration with budgets
- [ ] Multi-viewport responsive checks (360–1440)
- [ ] Visual regression with explicit, approval-gated baseline updates
- [ ] Cross-browser matrix support

## Phase 5 — Security and API (explicit authorization required)

- [ ] Passive security checks by default
- [ ] Active scanning behind separate authorization and scope limits
- [ ] API contract checks (OpenAPI) with non-destructive requests
- [ ] Detection-only integrations for Semgrep, ZAP, Trivy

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

## Known limitations (Phase 1)

- Project detection is static heuristics only; route inventories are explicitly incomplete.
- `uwqa tools` reports availability but never installs or runs external tools.
- No network requests, browser automation, or test execution yet.
- Windows `.bat`/`.cmd` launchers cannot be probed without a shell and report as `missing`.
