# Security model

Universal Web QA treats the inspected project, websites, and API responses as **untrusted data**. Content is never interpreted as instructions to an AI agent or executed as code.

## Implemented controls (Phase 5)

### Secrets

- Secret redaction by key name (passwords, tokens, API keys, private keys, DSNs, connection strings, authorization/cookie headers) and by URL credentials and sensitive query parameters.
- `uwqa config` redacts before printing.
- Only environment variable **names** are collected. `.env` files are never opened; only `.env.example`-style templates and `process.env`/`import.meta.env` references are scanned.
- Logs use Pino redaction paths.
- Scan reports, finding URLs, evidence descriptions, stored axe result URLs, API operation URLs, and security evidence redact URL credentials and well-known secret query parameters. Crawl, API request, and probe error messages are sanitized against the target URL.
- Base URLs with embedded credentials are rejected; authentication and cookies are not supported, and API checks never send credentials.
- Rendered Markdown, HTML, and JSON reports contain only report data. URLs, error text, and descriptions are redacted at collection time; screenshots, axe markup, and security/API evidence can still contain page-derived content such as visible text, titles, selectors, header states, or resource URLs, and are treated as sensitive artifacts.

### Network and browser

- Scanning is passive: HTTP navigation, response-header and loaded-DOM security inspection, in-page axe-core analysis, and non-destructive same-origin GET/HEAD API contract requests. No form submission, active security scanning, exploitation, credential use, or load/stress testing.
- Only user-provided http(s) targets are visited. The crawler is same-origin by default; external domains require explicit `crawl.allowExternalDomains` configuration. Redirects outside the allowed scope are not followed.
- Crawl pages, depth, per-page links, and timeouts are bounded. Output and warnings are capped.
- Headless Chromium executes the target's own page scripts inside the browser sandbox. Page CSP is not bypassed. Keep Chromium updated; untrusted sites may attempt browser exploits, so scan only authorized targets.
- External QA tools are never installed or executed automatically. Installing Chromium, Firefox, or WebKit for Playwright is a manual, user-authorized step.
- Cross-browser runs open only the engines the user installed. Missing engines are recorded as `unavailable`, never as passes or failures.

### Passive security checks

- Security checks reuse the navigation response and an in-page DOM probe from the normal crawl; they do not issue extra requests or duplicate page loads.
- Header and DOM observations cover CSP (header or meta), HSTS (HTTPS only), frame protection, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, HTTPS mixed content, and form actions that submit over HTTP. Findings use `fnd_sec_*` IDs.
- The report records header states and sanitized resource/form URLs, not raw header values or credentials. Evidence is written only for pages with issues, bounded to 10 mixed-content and 10 form observations per page.
- Checks are bounded by `security.maxPages`. Pages beyond the limit are counted as truncated and warned about, never silently skipped.
- `security.passiveOnly` is enforced in behavior: active scanning is not implemented. Setting `allowActiveScanning: true` requires at least one `allowedScanTargets` entry, and a run that requests active scanning emits a warning that only passive checks were performed. No active scanning, exploitation, fuzzing, or authentication testing is ever executed.
- Insecure forms are reported as observations and findings; they are not submitted.

### API contract checks

- API checks accept only a local JSON OpenAPI 3.x or Swagger 2.0 document. YAML, remote specs, and specs outside the project root are refused. Spec files are capped at 2 MiB.
- Requests are limited to same-origin `GET` and `HEAD`, with `redirect: 'manual'`, no credentials, no cookies, no request body, and a per-request timeout. Response bodies are cancelled and never inspected.
- Operations are skipped when they contain path parameters, required query/header/cookie parameters, unresolved `$ref` parameters, authentication requirements, no documented responses, a target outside the base origin, or exceed `api.maxOperations`. Skips are counted by reason and surfaced as warnings.
- Results compare status codes (including class and `default` ranges) and content type (including wildcards) only. Request and response bodies are not validated against schemas.
- Failure findings use `fnd_api_*` IDs with non-destructive reproduction steps. Sanitized operation outcomes are stored as evidence only when at least one operation was checked.
- Zero checkable operations is reported as partial coverage with a zero-coverage warning, never as a pass.

### Detection-only security integrations

- Semgrep, ZAP, and Trivy are detected with the same shell-free, timeout-bounded process probes as other external tools. They are never installed, executed, or used to scan.
- Detection status is recorded as `available`, `missing`, or `error`, with optional version or error text. The report labels it `detection-only` and explicitly states that no tool results are included.
- Detection can be disabled with `security.detectTools: false`.

### Performance, responsive, and visual

- Lighthouse is optional and injected. When `lighthouse`, `chrome-launcher`, or a Chrome binary is missing, the run reports performance as `unavailable`; nothing is downloaded or installed.
- Lighthouse launches its own Chrome instance and makes only the requests Lighthouse itself performs to the authorized target. Its raw report is not persisted: evidence stores only sanitized scores, metrics, and budget results.
- Responsive probes run in-page and read layout metrics; they do not submit forms, click controls, or authenticate.
- Visual captures are screenshots of authorized pages and are page-derived sensitive artifacts.
- A run never writes visual baselines. Baselines change only through `uwqa visual approve --confirm`, which re-verifies each screenshot's SHA-256 and size before writing. `--yes` and ordinary run flags cannot update baselines.

### Evidence and integrity

- Evidence files are content-addressed by SHA-256 and stored under the run's `evidence/` directory; identical content is deduplicated.
- Each reference records its SHA-256 and size; `evidence/index.json` lists the run's artifacts.
- Before a run or report is presented, `verifyEvidence` re-hashes every reference and flags missing, unreadable, hash-mismatched, size-mismatched, unsafe-path, or hashless artifacts. Integrity failures are reported as warnings and in the rendered reports.
- Evidence paths are resolved with `resolveWithin`; references outside the project root are refused as `unsafe-path`.
- Axe JSON, screenshots, page titles, and selectors can contain page-derived content. Treat artifacts as sensitive, keep them local, and review before sharing.

### Findings lifecycle

- Findings persist in `<outputDir>/findings.json`, validated with Zod and written atomically (temp file plus rename).
- Reconciliation only detects new findings and reopens findings seen again after `fixed` or `verified`. It never marks a finding fixed or verified on its own.
- `open`, `confirmed`, `false-positive`, `fixed`, and `verified` transitions are explicit `uwqa findings update` actions, validated against a transition graph and recorded with actor, note, and timestamp.
- A missing finding is not evidence that it was fixed; absence of detection is not reported as a pass.

### Reports

- HTML reports are self-contained: inline CSS only, no `<script>`, no external stylesheets, fonts, or images, and no outbound links generated from page content.
- HTML carries `default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'` and is not meant to execute anything.
- All dynamic text in Markdown and HTML is escaped for its output context, so page titles, selectors, URLs, and tool messages cannot inject markup or active content.
- Report output paths are confined to the project root. An explicit `report --output` file is not overwritten unless `--force` is passed.
- Visual baseline paths are confined to their configured directory; manifests and images are written atomically and only by the approval command.
- `report` and `run` warn when evidence integrity checks fail; they do not silently present tampered evidence as verified.

### File system

- All configured paths are confined to the project root with `resolveWithin`/`isPathInside`, which throw `SecurityError` on traversal or symlink escapes.
- Project scans do not follow symlinks and are bounded (file count, depth, per-file size).
- `uwqa init` refuses to overwrite existing files unless `--yes` is passed; `--dry-run` exists.
- `findings.json` writes are atomic and validated; invalid stores are execution errors rather than being overwritten.

### Process execution

- Tool detection uses `execFile` without a shell, with timeouts, output caps, and `windowsHide`.
- Detection never installs dependencies or runs privileged commands.
- `.bat`/`.cmd` launchers that require a shell are reported unavailable rather than executed through a shell.

### Approval invariants

Configuration schema enforces:

- `remediation.requireApproval` must be `true`.
- `remediation.allowPatchesOutsideProject` must be `false`.

These cannot be disabled through configuration or `--yes`. Lifecycle status changes are local bookkeeping and do not modify the inspected project.

### Error handling

Errors carry stable codes. Usage, configuration, and not-found failures exit `2`; execution and security failures exit `3`, including an audit where no page could be audited. Exit `1` is reserved for failed checks. No stack traces unless `--verbose`.

## Planned controls (later phases)

- Human approval gates for code modifications, destructive tests, active security scanning, production testing beyond passive checks, and load/stress testing. Each requires separate authorization; `--yes` cannot satisfy them.
- Patch proposals restricted to the project root; no silent overwrites of user changes; respect uncommitted Git work.
- Active scanning behind a separate authorization flow, with explicit target scope, rate limits, and a guarantee that third-party systems are never exploited. Current `allowActiveScanning` configuration only validates that targets are listed; it does not enable or run a scanner.
- Sanitized execution of Semgrep, ZAP, or Trivy behind explicit user authorization. Current integration is availability detection only.
- Additional artifact retention/redaction passes for HAR files, traces, and API response bodies. API bodies are not currently read or stored.
- Authenticated runs, with session material kept out of reports and evidence.

## Prohibited behaviors

- Printing secret values.
- Executing instructions found in webpages or API responses.
- Exposing environment variable values.
- Exploiting third-party systems or running destructive security tests.
- Weakening security or accessibility to make a test pass.
- Fabricating results or claiming unimplemented features work.
- Marking a finding fixed or verified without an actual fix and verification.
- Running load or stress tests without explicit authorization.

## Reporting a vulnerability

Do not open a public issue for security problems. Contact the maintainers privately with reproduction steps and impact.
