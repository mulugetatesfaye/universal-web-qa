# Changelog

All notable changes are documented here. This project follows [Semantic Versioning](https://semver.org/).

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
