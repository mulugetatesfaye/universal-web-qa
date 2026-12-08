# Running audits, lifecycle, and reports

This reference covers `uwqa run`, `uwqa report`, `uwqa findings`, the five-state lifecycle, evidence integrity, and report safety.

## `scan` versus `run`

| | `uwqa scan` | `uwqa run` |
| --- | --- | --- |
| Crawl and axe-core audit | yes | yes |
| Canonical `report.json` | yes | yes |
| Evidence index and integrity check | index yes; verification not surfaced | yes |
| Persistent `findings.json` reconciliation | no | yes |
| Markdown/HTML report files | no | according to `reporting.formats` |
| Finding lifecycle statuses in report | run-local | current store statuses |

Use `scan` for a quick, isolated result. Use `run` when findings should be tracked across runs or when the user wants Markdown/HTML reports.

## `uwqa run`

```bash
uwqa run \
  --base-url http://localhost:3000 \
  --viewport desktop-1280 \
  --max-pages 20 \
  --max-depth 2 \
  --report-formats json,markdown,html
```

- Crawl flags match `scan`.
- `--format text|json` controls console output only.
- `--report-formats` overrides `reporting.formats`; accepted values are `json`, `markdown`, and `html`.
- The canonical JSON report is always written. Markdown and HTML are written next to it as `report.md` and `report.html`.
- Exit `3` when the report status is `failed` (no page could be loaded or audited), after artifacts are written.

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
```

- Reports contain run metadata, severity/priority/lifecycle dashboards, findings with status/occurrences/reproduction/evidence/history, evidence integrity, pages, warnings, and limitations.
- HTML is self-contained and inert: inline CSS, no scripts, no external assets, restrictive CSP, escaped dynamic text.
- Markdown escapes dynamic text so page/tool content cannot inject active markup.
- Report and evidence content is page-derived and potentially sensitive. Keep it local; do not commit or share without review.
- A report is a snapshot plus current triage status, not a certification. Only one viewport is covered and axe-core detects a subset of issues.

## What to report to the user

State the target, viewport, crawl bounds, pages visited/failed/audited, findings by severity and priority, lifecycle counts, integrity warnings, report paths/formats, and remaining limitations. Explicitly separate detected issues, user-triage decisions, and unverified fixes.
