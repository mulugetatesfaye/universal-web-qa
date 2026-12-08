# Third-party licenses

Universal Web QA is licensed under Apache-2.0. All dependencies are free and open source; no paid services are required.

## Runtime and build dependencies

| Package | Version | License | Use |
| --- | --- | --- | --- |
| commander | 15.1.0 | MIT | CLI parsing |
| pino | 10.x | MIT | Structured logging |
| zod | 4.6.7 | MIT | Schema validation |
| playwright | 1.65.2 | Apache-2.0 | Browser automation provider (library only; browser binary installed separately) |
| axe-core | 4.14.1 | MPL-2.0 | Injected into audited pages for accessibility checks |
| typescript | 5.9.3 | Apache-2.0 | Build and type checking |
| vitest | 5.1.2 | MIT | Test runner |
| vite | 8.4.2 | MIT | Test tooling |
| @types/node | 22.20.7 | MIT | Node type definitions |

Transitive dependency licenses are recorded in `pnpm-lock.yaml`. Run `pnpm licenses list` to produce a full inventory for a release.

Markdown, HTML, and JSON report rendering uses only Node.js built-ins and project code: no template engine, CSS framework, or external asset is bundled. Reports embed no third-party scripts, styles, or fonts. PNG decoding and visual comparison also use only Node.js `node:zlib`; no image library is bundled.

Playwright browser binaries (Chromium, Firefox, WebKit) are downloaded separately (for example `pnpm exec playwright install chromium`) into the user's cache directory. They are not redistributed by this project; each downloaded browser carries its own license and third-party notices.

## Optional performance tooling (loaded, not bundled)

The performance module loads these packages dynamically at runtime only when performance checks run. They are not dependencies of this project, are never installed automatically, and their absence is reported as `unavailable`.

| Package | License | Use |
| --- | --- | --- |
| lighthouse | Apache-2.0 | Lab performance audit |
| chrome-launcher | Apache-2.0 | Launches Chrome for Lighthouse |

Lighthouse's raw report is not persisted; only sanitized scores, metrics, and budget outcomes are stored as evidence.

## External QA tools (detected, not bundled)

`uwqa tools` detects these tools when already installed. They are not dependencies of this project, are not downloaded or executed by it, and installing them is always left to the user.

| Tool | License | Notes |
| --- | --- | --- |
| Lighthouse | Apache-2.0 | Performance checks (optional; loaded dynamically, not bundled) |
| Vitest | MIT | Test runner integration |
| pa11y | LGPL-3.0 | Weak copyleft; invoked as an external process only |
| html-validate | MIT | Static HTML checks |
| OWASP ZAP | Apache-2.0 | Security scanning; availability detection only |
| Semgrep | LGPL-2.1 | Static analysis; availability detection only |
| k6 | AGPL-3.0 | Load testing; detection only, separate authorization required |
| Trivy | Apache-2.0 | Vulnerability scanning; availability detection only |

Phase 5 integrates Semgrep, ZAP, and Trivy as detection-only entries in security reports. It never executes them, and no tool output is redistributed. Playwright and axe-core remain observable through `uwqa tools`, but they are also bundled dependencies used by `uwqa scan`.

### Copyleft notes

- **MPL-2.0 (axe-core):** axe-core is used unmodified as a dependency. Obligations apply to modified files of the covered library, not to this project. Its source is injected into audited pages at runtime; it is not vendored into this repository.
- **LGPL (pa11y, Semgrep):** keep them as separate executables; do not statically link or vendor modified sources.
- **AGPL-3.0 (k6):** only detected, never bundled. k6 is run as an external process solely when the user explicitly authorizes load testing. Do not incorporate k6 source into this project.

## Fixtures

Synthetic example projects under `fixtures/` are original test data. Any secret-like strings are fake and intentionally non-functional.
