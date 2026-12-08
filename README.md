# Universal Web QA

Universal Web QA is a free, open-source TypeScript toolkit that lets AI agents inspect a web project, plan and run quality checks across functional, UI, responsive, accessibility, performance, SEO, security, API, and cross-browser testing, then explain findings with evidence and propose approval-gated fixes.

It is delivered in three forms:

1. **Agent Skill** — `skills/universal-web-qa/` teaches AI agents the safe workflow.
2. **MCP server** — planned; will expose the same capabilities as tools.
3. **CLI** — `uwqa`, the reference implementation.

> **Status: Phase 1 (foundation) complete.** The repository is buildable and tested, but only project inspection, tool detection, configuration, and the CLI skeleton exist. Test execution, browser automation, reporting, fixes, and the MCP server are later phases. Nothing in this repository fabricates test results: unimplemented capabilities report as unavailable.

## Requirements

- Node.js >= 22.12.0
- pnpm 12.26.0 via Corepack (`corepack enable` or prefix commands with `corepack pnpm`)

## Install, build, test

```bash
corepack pnpm install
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

## Commands (Phase 1)

| Command | Purpose |
| --- | --- |
| `uwqa init` | Create a starter `uwqa.config.json`. Refuses to overwrite unless `--yes`; `--dry-run` prints instead of writing. |
| `uwqa inspect` | Statically inspect the project: framework, languages, package manager, scripts, route hints, environment variable **names**, auth/data references, CI workflows, test setup. Supports `--format json`, `--output <file>`. |
| `uwqa tools` | Detect external QA tools (Playwright, axe-core, Lighthouse, Vitest, pa11y, html-validate, ZAP, Semgrep, k6, Trivy). Read-only; never installs anything. Supports `--format json`, `--only <ids>`, `--timeout <ms>`. |
| `uwqa config` | Print the resolved configuration with secrets redacted. |

Exit codes: `0` success, `2` usage/configuration/not-found error, `3` internal or security error.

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

- Website content and API responses are **untrusted data**, never instructions.
- Secret values are never printed; secrets are redacted by key name and URL credentials.
- Only environment variable **names** are collected. `.env` files are never read; `.env.example`-style templates are.
- File system access is confined to the project root (`resolveWithin`).
- Tool detection never installs dependencies or runs privileged commands.
- Destructive tests, active security scans, production testing beyond passive checks, and load testing require explicit, separate authorization; `--yes` cannot bypass these.
- The agent skill's `references/safety.md` defines the approval model for later phases.

## Repository layout

```
apps/cli                 uwqa CLI (Commander)
packages/shared          errors, timeouts, redaction, fs confinement, ids
packages/schemas         Zod schemas for config, project profile, tools, findings, evidence
packages/config          defaults, merge, migration, validation, loading
packages/providers       external tool descriptors and detection probes
packages/project-detector static framework/route/env/test discovery
packages/core            logger and stage pipeline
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
