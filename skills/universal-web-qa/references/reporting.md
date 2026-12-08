# Running audits, lifecycle, and reports

This reference covers `uwqa run`, `uwqa report`, `uwqa visual approve`, `uwqa findings`, the five-state lifecycle, evidence integrity, and report safety.

## `scan` versus `run`

| | `uwqa scan` | `uwqa run` |
| --- | --- | --- |
| Crawl and axe-core audit | yes | yes |
| Responsive / visual / compatibility / performance / security / API passes | no | when enabled and configured |
| Canonical `report.json` | yes | yes |
| Evidence index and integrity check | index yes; verification not surfaced | yes |
| Persistent `findings.json` reconciliation | no | yes |
| Markdown/HTML report files | no | according to `reporting.formats` |
| Finding lifecycle statuses in report | run-local | current store statuses |

Use `scan` for a quick, isolated accessibility result. Use `run` when findings should be tracked across runs, when other modules are wanted, or when the user wants Markdown/HTML reports.

## `uwqa run`

```bash
uwqa run \
  --base-url http://localhost:3000 \
  --viewport desktop-1280 \
  --viewports mobile-360,tablet-768,desktop-1280 \
  --browsers chromium,firefox,webkit \
  --max-pages 20 \
  --max-depth 2 \
  --report-formats json,markdown,html
```

- Crawl flags match `scan`.
- Modules come from configuration: `modules` must include the module id and its own `enabled` flag must be true. Visual uses the `ui` module id. `run` fails with a usage error if no executable module is enabled.
- `--viewports` overrides the responsive and visual viewport label lists for that run. `--browsers` overrides the compatibility engine list. Only labels defined in `viewports` and the engines `chromium`, `firefox`, `webkit` are accepted.
- Responsive, visual, compatibility, and performance sections are optional additions to the report; a module that fails for a non-fatal reason becomes a warning and its section is omitted.
- `--format text|json` controls console output only. The JSON envelope is `{ report, lifecycle, findingStore, artifacts }`.
- `--report-formats` overrides `reporting.formats`; accepted values are `json`, `markdown`, and `html`.
- The canonical JSON report is always written. Markdown and HTML are written next to it as `report.md` and `report.html`.
- Exit `3` when the report status is `failed` (no page could be loaded or audited), after artifacts are written.

### Module results and honesty

- **Responsive:** findings (`fnd_resp_*`) for horizontal overflow (when `failOnOverflow`) and missing/incorrect viewport meta at widths up to 768px.
- **Visual:** findings (`fnd_vis_*`) when a screenshot differs beyond the threshold. A missing baseline produces a warning, not a pass. Runs never update baselines.
- **Compatibility:** findings (`fnd_comp_*`) for pages that fail in a specific engine. Engines without an installed browser are `unavailable`, never passes.
- **Performance:** optionally loads Lighthouse and compares scores and core Web Vitals against budgets, producing `fnd_perf_*` findings. Missing tooling is `unavailable`. Evidence stores sanitized scores, metrics, and budget outcomes, not the raw Lighthouse report.
- **Security (passive):** findings (`fnd_sec_*`) for missing CSP/HSTS/frame/XCTO/Referrer-Policy/Permissions-Policy protections, HTTPS mixed content, and insecure form actions. Semgrep/ZAP/Trivy status is `detection-only`; the tools are never executed. Pages beyond `security.maxPages` are truncated and warned about.
- **API:** findings (`fnd_api_*`) for status or content-type deviations on same-origin GET/HEAD operations. Parameterized, authenticated, external, malformed, and no-response operations are skipped and counted. Zero checked operations is partial coverage, never a pass. Bodies and schemas are not validated.
- Every `unavailable`, skipped, truncated, or missing-baseline state must be reported as such; never describe it as a pass.

## Finding lifecycle

Persistent findings live in `<reporting.outputDir>/findings.json` (`schemaVersion: 1`).

Statuses:

| Status | Meaning | Allowed next |
| --- | --- | --- |
| `open` | Detected, not triaged | `confirmed`, `false-positive`, `fixed` |
| `confirmed` | Reproduced/accepted as real | `false-positive`, `fixed` |
| `false-positive` | Rejected as not a real issue | `open` |
| `fixed` | A fix was made; not yet verified | `verified`, `open` |
| `verified` | Verified fixed by a later check | `open` |

Reconciliation rules on each `run`:

- New deterministic finding ID → `open`, occurrence 1, `detected` history.
- Already `open`, `confirmed`, or `false-positive` → occurrence incremented; status retained.
- Previously `fixed` or `verified` and detected again → reopened to `open`, verification reset, `reopened` history.
- Missing from the current run → **nothing changes**. No automatic fixed/verified transition.

Each record stores first/last seen, last run, occurrence count (capped), and up to 100 history entries with actor, note, and timestamps. Store writes are atomic.

Commands:

```bash
uwqa findings list
uwqa findings list --status open --format json
uwqa findings update <id> --status confirmed --note "Reproduced manually"
uwqa findings update <id> --status fixed --note "Fix in PR 123"
uwqa findings update <id> --status verified --note "Re-ran and confirmed"
```

Only change status when the user explicitly asks and gives a reason. Never auto-mark `fixed` or `verified`; a finding disappearing is not proof of a fix. If the user asks to verify a fix, run an authorized audit first and report what it actually showed.

## `uwqa visual approve`

```bash
uwqa visual approve --from <runId> --confirm
```

- Visual baselines are stored under `visual.baselineDir` (default `.uwqa/visual-baselines`) as `manifest.json` plus `images/`.
- This command is the **only** baseline writer. `uwqa run` only compares against existing baselines.
- It re-verifies each screenshot's SHA-256 and size against the run's evidence before writing, and writes atomically.
- `--confirm` is required. Never run it without explicit user approval of the specific run and viewports, and never treat `--yes` as a substitute.
- Approving baselines accepts the current rendering as expected. Say plainly that this masks those visual differences until the next change.

## Priority

Findings carry a deterministic priority from severity plus confidence:

- severity rank (`critical` → 0, `high` → 1, `medium` → 2, `low` → 3, `informational` → 4)
- confidence offset (`confirmed`/`high` → 0, `medium` → 1, `low` → 2)
- sum is clamped to `P0`–`P4`

`P0` is the most urgent. axe-core findings are high confidence, so critical maps to `P0`, serious to `P1`, moderate to `P2`, minor to `P3`/`P4` depending on severity mapping.

## Evidence integrity

- Evidence files are content-addressed: `<sha256>.<ext>`.
- Each reference includes `path`, `sha256`, `sizeBytes`, `kind`, and description.
- `evidence/index.json` lists the run's references.
- After `run` and during `report`, every reference is re-hashed. Statuses: `verified`, `no-hash`, `missing`, `unreadable`, `hash-mismatch`, `size-mismatch`, `unsafe-path`.
- Any status other than `verified`/`no-hash` is an integrity warning. Surface it and do not call that evidence verified.

## `uwqa report`

```bash
uwqa report                          # latest run, Markdown to run dir
uwqa report --format html --stdout  # print self-contained HTML
uwqa report <runId> --format json    # canonical JSON for a specific run
uwqa report --output qa/report.md --force
```

- With no run id, the most recently finished valid run is selected; invalid/unreadable run directories are skipped with a warning.
- `--output` is resolved inside the project root and refuses to overwrite without `--force`.
- Current lifecycle statuses from `findings.json` are overlaid when the store exists; otherwise run-local statuses are shown with a note.
- `--stdout` and `--output` cannot be combined.

## Report artifacts and safety

```
<outputDir>/runs/<runId>/
  report.json
  report.md          # when rendered
  report.html        # when rendered
  evidence/
    <sha256>.json
    <sha256>.png
    index.json

<baselineDir>/        # default .uwqa/visual-baselines
  manifest.json
  images/<key>.png
```

- Reports contain run metadata, severity/priority/lifecycle dashboards, findings with status/occurrences/reproduction/evidence/history, evidence integrity, pages, warnings, and limitations. When those modules ran, they also include performance budgets and metrics, responsive checks per viewport, visual comparisons, the cross-browser matrix, passive security page/tool status, and API contract coverage with skipped-operation reasons.
- HTML is self-contained and inert: inline CSS, no scripts, no external assets, restrictive CSP, escaped dynamic text.
- Markdown escapes dynamic text so page/tool content cannot inject active markup.
- Report, evidence, and baseline content is page-derived and potentially sensitive. Keep it local; do not commit or share without review.
- A report is a snapshot plus current triage status, not a certification. It covers only the configured viewports, engines, pages, and budgets. axe-core detects a subset of issues, Lighthouse is a lab measurement, and `unavailable` capabilities are not passes.

## What to report to the user

State the target, primary viewport, crawl bounds, pages visited/failed/audited, findings by module/severity/priority, lifecycle counts, integrity warnings, report paths/formats, and remaining limitations. State which module passes ran, which viewports and engines were covered, performance budget results or `unavailable`, visual baseline status, passive security coverage and detection-only tool status, API operations checked/passed/failed/skipped and any zero coverage, and whether any capability was missing. Explicitly separate detected issues, user-triage decisions, and unverified fixes.
