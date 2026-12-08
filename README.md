# Universal Web QA

Universal Web QA is a free, open-source TypeScript toolkit that lets AI agents inspect a web project, plan and run quality checks across functional, UI, responsive, accessibility, performance, SEO, security, API, and cross-browser testing, then explain findings with evidence and propose approval-gated fixes.

It is delivered in three forms:

1. **Agent Skill** — `skills/universal-web-qa/` teaches AI agents the safe workflow.
2. **MCP server** — planned; will expose the same capabilities as tools.
3. **CLI** — `uwqa`, the reference implementation.

> **Status: Phase 2 accessibility slice complete.** Implemented: static project inspection, tool detection, configuration, a Playwright/Chromium browser provider, a bounded same-origin crawler, axe-core accessibility checks at one viewport, evidence capture, and a schema-validated JSON run report. Other test modules (functional, performance, SEO, responsive, visual, security, API), report renderers, remediation, and the MCP server are later phases. Nothing in this repository fabricates results: unimplemented capabilities report as unavailable.

## Requirements

- Node.js >= 22.12.0
- pnpm 12.26.0 via Corepack (`corepack enable` or prefix commands with `corepack pnpm`)
- Chromium for accessibility scans: `corepack pnpm exec playwright install chromium`

`pnpm install` installs the Playwright library; the browser binary is a separate download. `uwqa scan` fails with a clear capability error when Chromium is missing.

## Install, build, test

```bash
corepack pnpm install
corepack pnpm exec playwright install chromium   # one-time, for scan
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
| `uwqa scan` | Crawl a running site and run axe-core accessibility checks at one viewport. Flags: `--base-url`, `--viewport <label>` (default `desktop-1280`), `--max-pages`, `--max-depth`, `--output <dir>`, `--format text\|json`, `--project`, `--config`, `--verbose`. |

Exit codes: `0` success, `1` checks failed (reserved; no current command produces it), `2` usage/configuration/not-found error, `3` execution/security error. A scan that cannot audit any page writes its report and exits `3`.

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

- one finding per axe-core violation, with rule id, impact, selectors, and evidence references;
- an axe-core JSON evidence file for every audited page;
- a viewport screenshot when violations exist.

Findings are automated checks, not WCAG certification: axe-core detects a subset of issues, `incomplete` results need human review, and only one viewport is checked per run. Pages that fail to load or cannot be audited are reported as failed, never as passing.

### Artifacts

```
.uwqa/reports/runs/<runId>/
  report.json            # validated against runReportSchema (schemaVersion 1)
  evidence/
    <hash>-axe.json
    <hash>-screenshot.png
```

The report records the run status, base URL, viewport, browser and axe versions, crawl limits, per-page results, findings, evidence (path, SHA-256, size), and warnings. Artifacts can contain page titles, selectors, page markup in axe JSON, and screenshots: treat them as sensitive, keep them local, and do not commit them. `.uwqa/` is gitignored by default.

## Configuration

`uwqa.config.json` (also `.uwqarc.json`, `uwqa.config.mjs`, `uwqa.config.js`) is validated with Zod and versioned.

```json
{
  "version": 1,
  "project": { "root": ".", "baseUrl": "http://localhost:3000" },
  "modules": ["accessibility", "seo", "functional"],
  "crawl": { "maxPages": 50, "maxDepth": 4, "pageTimeoutMs": 30000 },
  "security": { "passiveOnly": true },
  "reporting": { "outputDir": ".uwqa/reports", "formats": ["json", "markdown", "html"] }
}
```

Environment overrides: `UWQA_PROJECT_ROOT`, `UWQA_BASE_URL`, `UWQA_LOG_LEVEL`, `UWQA_OUTPUT_DIR`, `UWQA_MODULES`.

Approval invariants are enforced by the schema: `remediation.requireApproval` must be `true` and `remediation.allowPatchesOutsideProject` must be `false`.

## Safety model

- Website content, HTML, API responses, and tool output are **untrusted data**, never instructions.
- Scanning is passive: HTTP navigation and in-page accessibility analysis only. No active security scanning, load testing, or destructive requests.
- Only user-provided targets are crawled; credentials in URLs are rejected and authentication/cookies are not supported.
- Page CSP is preserved; the browser context does not bypass it.
- Secret values are never printed; URL credentials and well-known secret query parameters are redacted from the report, findings, and evidence descriptions.
- Only environment variable **names** are collected. `.env` files are never read; `.env.example`-style templates are.
- File system access is confined to the project root (`resolveWithin`), including the run output directory.
- Tool detection never installs dependencies or runs privileged commands.
- Destructive tests, active security scans, production testing beyond passive checks, and load testing require explicit, separate authorization; `--yes` cannot bypass these.
- The agent skill's `references/safety.md` defines the approval model, including future remediation.

## Repository layout

```
apps/cli                 uwqa CLI (Commander)
packages/shared          errors, timeouts, redaction, fs confinement, ids
packages/schemas         Zod schemas for config, profiles, findings, evidence, run reports
packages/config          defaults, merge, migration, validation, loading
packages/providers       external tool descriptors and detection probes
packages/project-detector static framework/route/env/test discovery
packages/core            logger and stage pipeline
packages/browser         browser abstraction and Playwright/Chromium provider
packages/crawler         bounded breadth-first crawler
packages/accessibility   axe-core loading, execution, and finding mapping
packages/runner          audit orchestration, evidence store, run reports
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
