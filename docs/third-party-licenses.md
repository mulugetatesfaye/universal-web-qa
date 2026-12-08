# Third-party licenses

Universal Web QA is licensed under Apache-2.0. All dependencies are free and open source; no paid services are required.

## Runtime and build dependencies

| Package | Version | License | Use |
| --- | --- | --- | --- |
| commander | 15.1.0 | MIT | CLI parsing |
| pino | 10.x | MIT | Structured logging |
| zod | 4.6.7 | MIT | Schema validation |
| typescript | 5.9.3 | Apache-2.0 | Build and type checking |
| vitest | 5.1.2 | MIT | Test runner |
| vite | 8.4.2 | MIT | Test tooling |
| @types/node | 22.20.7 | MIT | Node type definitions |

Transitive dependency licenses are recorded in `pnpm-lock.yaml`. Run `pnpm licenses list` to produce a full inventory for a release.

## External QA tools (detected, not bundled)

`uwqa tools` detects these tools when already installed. They are not dependencies of this project, are not downloaded or executed by it in Phase 1, and installing them is always left to the user.

| Tool | License | Notes |
| --- | --- | --- |
| Playwright | Apache-2.0 | Browser automation (Phase 2) |
| axe-core | MPL-2.0 | File-level copyleft; used as a library |
| Lighthouse | Apache-2.0 | Performance checks (Phase 4) |
| Vitest | MIT | Test runner integration |
| pa11y | LGPL-3.0 | Weak copyleft; invoked as an external process only |
| html-validate | MIT | Static HTML checks |
| OWASP ZAP | Apache-2.0 | Security scanning (Phase 5, authorization required) |
| Semgrep | LGPL-2.1 | Static analysis; detection only |
| k6 | AGPL-3.0 | Load testing; detection only, separate authorization required |
| Trivy | Apache-2.0 | Vulnerability scanning; detection only |

### Copyleft notes

- **MPL-2.0 (axe-core):** obligations apply to modified files of the covered library, not to this project.
- **LGPL (pa11y, Semgrep):** keep them as separate executables; do not statically link or vendor modified sources.
- **AGPL-3.0 (k6):** only detected, never bundled. k6 is run as an external process solely when the user explicitly authorizes load testing. Do not incorporate k6 source into this project.

## Fixtures

Synthetic example projects under `fixtures/` are original test data. Any secret-like strings are fake and intentionally non-functional.
