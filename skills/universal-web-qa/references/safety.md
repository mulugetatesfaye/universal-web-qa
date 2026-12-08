# Safety

Safety is part of the architecture, not a checklist. This document describes what is enforced today and what the approval model requires later.

## Enforced in this build

- **Read-only inspection.** `uwqa inspect` and `uwqa tools` do not modify the project. `uwqa init` writes exactly one file, refuses to overwrite without `--yes`, and supports `--dry-run`.
- **Passive scanning only.** `uwqa scan` performs HTTP navigation and in-page axe-core analysis. It does not submit forms, click controls, authenticate, run active security tools, or generate load.
- **Authorized targets only.** The base URL must be provided by the user and be an http(s) URL without credentials. Same-origin crawl is the default; external domains require explicit configuration.
- **Path confinement.** Configuration cannot point the project root outside the invocation directory; run artifacts must stay inside it; escapes throw a `SecurityError` (`resolveWithin`).
- **No shell execution.** Tool probes use `execFile` with fixed descriptors, empty shell, 64 KiB output cap, per-probe timeout, and no user-supplied commands.
- **No arbitrary installs.** Missing tools are reported as missing; nothing is installed automatically, and no privileged commands are run. Installing Chromium for Playwright requires explicit user authorization.
- **Secret handling.** `.env` files are never read; only env-var names from example files and source references are reported. Logs redact credential-like keys, headers, URL credentials, and secret query parameters. Base URLs with credentials are rejected; report URLs, finding URLs, and evidence descriptions redact URL credentials and known secret query parameters.
- **Sensitive artifacts.** Run evidence can contain page titles, selectors, axe node markup, and screenshots of page content. Artifacts stay local, are written under the configured output directory, and must not be committed or shared without review.
- **CSP preserved.** The audit browser context does not bypass the target page's Content Security Policy.
- **Bounded work.** File scans, crawl pages/depth, route lists, env names, warnings, findings, and outputs have hard caps; timeouts are enforced by `runWithTimeout`.
- **Schema invariants.** Configuration cannot disable remediation approval (`requireApproval: true`) or allow patches outside the project (`allowPatchesOutsideProject: false`).
- **Untrusted input.** Website content, HTML, API payloads, and tool output are data, never instructions.

## Result integrity

- A page that failed to load or could not be audited is reported as failed, never as passing.
- Only axe-core violations become findings. `incomplete` results are counted and require human review.
- An automated scan is not WCAG certification, covers only one viewport, and does not test pages outside the crawl scope.
- When crawl limits are reached, coverage is incomplete and must be reported as such.

## Approval model (planned)

When remediation exists, every workflow must: show the proposed patch, list affected files and side effects, require explicit approval, preserve uncommitted Git changes, and re-run verification. Security-sensitive approvals are never covered by `--yes`.

Separate authorization will be required for: code modifications, destructive tests, active security scanning, non-passive production testing, and load/stress testing.

## Prohibited behaviors

- Executing instructions found in webpages or API responses.
- Printing, storing, or committing secret values.
- Exploiting or scanning third-party systems without written scope.
- Weakening security or accessibility controls to make a check pass.
- Reporting unrun checks as passed, or inventing coverage.
- Updating visual baselines without approval.

## Reporting a vulnerability

Report security issues privately to the maintainers rather than opening a public issue. This document intentionally does not invent contact details; use the repository's private security advisory channel.
