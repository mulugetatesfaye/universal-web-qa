# Changelog

All notable changes are documented here. This project follows [Semantic Versioning](https://semver.org/).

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
