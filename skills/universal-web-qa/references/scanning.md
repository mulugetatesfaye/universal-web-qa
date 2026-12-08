# Scanning

`uwqa scan` runs the isolated accessibility slice: it crawls an authorized, running site with headless Chromium and runs axe-core on each successfully loaded page at a single viewport, writing only `report.json`. `uwqa run` performs the same accessibility audit plus enabled responsive, performance, visual, compatibility, passive security, and API contract passes, persistent finding reconciliation, evidence verification, and report rendering; see `reporting.md`.

## Prerequisites

- Node.js 22+ and a built CLI (`pnpm build`).
- Playwright with Chromium installed: `pnpm exec playwright install chromium`. Installing a browser is a download; ask the user before running it.
- Optional: Firefox and WebKit for the cross-browser matrix (`pnpm exec playwright install firefox webkit`), and `lighthouse` plus `chrome-launcher` in the project for performance. Neither is installed automatically; absence is reported as `unavailable`.
- The site is already running and its base URL is reachable.
- Configuration allows crawling (`crawl.enabled`); for `scan`, the `accessibility` module must be included.
- The user is authorized to test the target. Authentication is not supported.

## What a scan does

1. Validates the base URL (absolute http/https, no embedded credentials) and confines the output directory to the project root.
2. Launches headless Chromium and creates one browser context at the selected viewport.
3. Crawls breadth-first from the base URL:
   - same-origin by default; `crawl.allowExternalDomains` widens scope explicitly;
   - `crawl.excludePatterns` glob patterns skip matching URLs;
   - `crawl.maxPages` and `crawl.maxDepth` bound the walk;
   - redirects outside the allowed scope are not followed;
   - HTTP >= 400 and navigation failures are recorded as failed pages.
4. Injects axe-core into each successful page without bypassing the page's CSP, then runs it with `resultTypes: ['violations', 'incomplete']`.
5. Writes evidence and findings, then validates and saves the run report.

No forms are submitted, no buttons are clicked, no credentials are used, and no active security tests run.

## What `uwqa run` adds

After the primary crawl, these passes run when their module is enabled and configured:

| Pass | What it does | Missing capability |
| --- | --- | --- |
| Responsive | Probes each configured viewport for horizontal overflow and viewport meta; findings plus captures | Browser unavailable → capability error |
| Visual | Screenshots each configured viewport, compares to approved baselines, writes mismatch findings | No baseline → warning; browser unavailable → capability error |
| Compatibility | Reuses the primary crawl for the primary engine, crawls other configured engines, records page failures per engine | Engine binary missing → `unavailable` |
| Performance | Runs Lighthouse on up to `performance.maxPages` pages and evaluates budgets | Lighthouse/Chrome missing → `unavailable` |
| Security (passive) | Reads navigation headers and a DOM probe during the crawl for CSP, HSTS, frame protection, XCTO, Referrer-Policy, Permissions-Policy, mixed content, and insecure form actions | Probe failure → partial page result/warning |
| API | Reads a local JSON OpenAPI 3.x/Swagger 2.0 spec and sends same-origin GET/HEAD requests with no credentials/body/redirects; compares status and content type | Spec missing/invalid/out of scope → `unavailable` |

A run never writes visual baselines. Baseline updates require `uwqa visual approve <runId> --confirm`.

Passive security checks do not duplicate navigation and never run active scanners. Semgrep, ZAP, and Trivy are recorded as `detection-only`, never executed. API checks skip operations with path parameters, required parameters, authentication, unresolved `$ref` parameters, external targets, or no documented responses; skipped counts and zero coverage are reported as warnings, not passes. API bodies are not validated.

## Command

```bash
uwqa scan \
  --base-url http://localhost:3000 \
  --viewport desktop-1280 \
  --max-pages 20 \
  --max-depth 2
```

Useful flags:

| Flag | Default | Notes |
| --- | --- | --- |
| `--base-url` | `project.baseUrl` | Required if no base URL is configured |
| `--viewport` | `desktop-1280` | One configured label per run: `mobile-360`, `mobile-390`, `tablet-768`, `laptop-1024`, `desktop-1280`, `desktop-1440` |
| `--max-pages` | `crawl.maxPages` (50) | 1–10,000 |
| `--max-depth` | `crawl.maxDepth` (4) | 0–20; depth 0 visits only the base page |
| `--output` | `reporting.outputDir` | Confined to the project root |
| `--format` | `text` | `json` prints the full report to stdout |

Start small (`--max-pages 10 --max-depth 1`) before broadening a scan.

## Artifacts

```
<outputDir>/runs/<runId>/
  report.json
  evidence/
    <sha256>.json
    <sha256>.png
    index.json
```

- `report.json` is validated against `runReportSchema` (schemaVersion 1). It includes status, base URL, viewport, browser/axe versions, crawl limits, per-page results, findings, evidence references (project-relative path, SHA-256, size), warnings, and summary priority counts.
- Every audited page gets an axe-core JSON evidence file. Its `url` is redacted. Evidence filenames are content hashes; identical content is stored once.
- `evidence/index.json` lists the run's evidence references.
- A viewport screenshot is captured only when violations exist.
- Artifacts may still contain page titles, selectors, axe node markup, and visible page content in screenshots. Treat them as sensitive, keep them local, and do not commit them.
- `uwqa scan` does not write `findings.json` or Markdown/HTML reports; use `uwqa run` for that.

## Interpreting results

- **Violations** become findings. axe impact maps to severity: `critical` → critical, `serious` → high, `moderate` → medium, `minor`/none → medium/low.
- **Findings are automated checks, not a compliance certificate.** axe-core detects a subset of WCAG issues, and results depend on the page state at scan time.
- **Incomplete** results are counted per page; they require human review and are not findings.
- **Failed pages** (navigation errors, HTTP >= 400, redirects outside scope, axe failures) were not audited. Never describe them as passing.
- **Crawl limits** and **accessibility errors** appear in `warnings`. If a limit was reached, coverage is incomplete.
- Only one viewport is checked per accessibility run. Responsive behavior, visual regressions, and visual issues are covered only by the optional module passes described above, at their configured viewports.
- The report status is `failed` when no page could be loaded or audited; the CLI then exits `3` after writing the report.

## Failure modes

| Symptom | Meaning |
| --- | --- |
| Capability error mentioning Playwright | Library missing; install project dependencies |
| Capability error mentioning Chromium | Browser binary missing; ask before running `pnpm exec playwright install chromium` |
| Compatibility section lists an engine as `unavailable` | Firefox/WebKit binary missing; that engine was not tested |
| Performance section is `unavailable` | `lighthouse`, `chrome-launcher`, or Chrome missing; no install is automatic |
| Visual section warns about missing baselines | No approved baseline exists yet; do not treat this as a pass |
| `USAGE` error about credentials | Base URL contains credentials; authentication is unsupported |
| `SECURITY` error about output | Output directory escapes the project root |
| `Scan failed: no reachable page was audited` | Every page failed; report contains per-page errors |

## What to report to the user

State the target, viewport(s), crawl bounds, pages visited, pages failed, audited pages, findings by module and severity, warnings, and report path. Mention `incomplete` counts and manual-review needs. State which module passes actually ran, which viewports and engines were covered, and which capabilities were `unavailable` or had no baseline. Offer next steps that are actually available, such as a deeper scan of the same site, enabling another installed module, or static project inspection; do not offer remediation or unimplemented modules as if they exist.
