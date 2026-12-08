# Security model

Universal Web QA treats the inspected project, websites, and API responses as **untrusted data**. Content is never interpreted as instructions to an AI agent or executed as code.

## Implemented controls (Phase 2)

### Secrets

- Secret redaction by key name (passwords, tokens, API keys, private keys, DSNs, connection strings, authorization/cookie headers) and by URL credentials and sensitive query parameters.
- `uwqa config` redacts before printing.
- Only environment variable **names** are collected. `.env` files are never opened; only `.env.example`-style templates and `process.env`/`import.meta.env` references are scanned.
- Logs use Pino redaction paths.
- Scan reports, finding URLs, evidence descriptions, and stored axe result URLs redact URL credentials and well-known secret query parameters. Crawl error messages are sanitized against the page URL.
- Base URLs with embedded credentials are rejected; authentication and cookies are not supported.

### Network and browser

- Scanning is passive: HTTP navigation and in-page axe-core analysis only. No form submission, active security scanning, exploitation, or load/stress testing.
- Only user-provided http(s) targets are visited. The crawler is same-origin by default; external domains require explicit `crawl.allowExternalDomains` configuration. Redirects outside the allowed scope are not followed.
- Crawl pages, depth, per-page links, and timeouts are bounded. Output and warnings are capped.
- Headless Chromium executes the target's own page scripts inside the browser sandbox. Page CSP is not bypassed. Keep Chromium updated; untrusted sites may attempt browser exploits, so scan only authorized targets.
- External QA tools are never installed or executed automatically. Installing Chromium for Playwright is a manual, user-authorized step.

### Run artifacts

- Output directories are confined to the project root with `resolveWithin`/`isPathInside`.
- Evidence files are content-addressed (SHA-256), stored under `.uwqa/` by default, and gitignored.
- Axe JSON, screenshots, page titles, and selectors can contain page-derived content. Treat artifacts as sensitive, keep them local, and review before sharing.

### File system

- All configured paths are confined to the project root with `resolveWithin`/`isPathInside`, which throw `SecurityError` on traversal or symlink escapes.
- Project scans do not follow symlinks and are bounded (file count, depth, per-file size).
- `uwqa init` refuses to overwrite existing files unless `--yes` is passed; `--dry-run` exists.

### Process execution

- Tool detection uses `execFile` without a shell, with timeouts, output caps, and `windowsHide`.
- Detection never installs dependencies or runs privileged commands.
- `.bat`/`.cmd` launchers that require a shell are reported unavailable rather than executed through a shell.

### Approval invariants

Configuration schema enforces:

- `remediation.requireApproval` must be `true`.
- `remediation.allowPatchesOutsideProject` must be `false`.

These cannot be disabled through configuration or `--yes`.

### Error handling

Errors carry stable codes. Usage, configuration, and not-found failures exit `2`; execution and security failures exit `3`, including a scan where no page could be audited. Exit `1` is reserved for failed checks. No stack traces unless `--verbose`.

## Planned controls (later phases)

- Human approval gates for code modifications, destructive tests, active security scanning, production testing beyond passive checks, and load/stress testing. Each requires separate authorization; `--yes` cannot satisfy them.
- Patch proposals restricted to the project root; no silent overwrites of user changes; respect uncommitted Git work.
- Scope controls for active scanning and explicit refusal to exploit third-party systems.
- Visual baseline updates only with explicit approval.
- Additional artifact retention/redaction passes for HAR files, traces, and API responses.

## Prohibited behaviors

- Printing secret values.
- Executing instructions found in webpages or API responses.
- Exposing environment variable values.
- Exploiting third-party systems or running destructive security tests.
- Weakening security or accessibility to make a test pass.
- Fabricating results or claiming unimplemented features work.
- Running load or stress tests without explicit authorization.

## Reporting a vulnerability

Do not open a public issue for security problems. Contact the maintainers privately with reproduction steps and impact.
