import type { FindingStatus, Priority, Severity } from '@uwqa/schemas';
import type { ReportRenderOptions } from './types.js';
import {
  evidenceLinkedFindingIds,
  evidenceStatus,
  findingPriority,
  formatBytes,
  generatedAt,
  priorityCounts,
} from './types.js';

const PRIORITY_ORDER: readonly Priority[] = ['P0', 'P1', 'P2', 'P3', 'P4'];
const SEVERITY_ORDER: readonly Severity[] = ['critical', 'high', 'medium', 'low', 'informational'];
const STATUS_ORDER: readonly FindingStatus[] = ['open', 'confirmed', 'false-positive', 'fixed', 'verified'];

const STYLES = `
:root { color-scheme: light; --ink: #172033; --muted: #5b6475; --line: #d9dee8; --panel: #ffffff; --bg: #f4f6fa; --accent: #2457d6; --ok: #177245; --warn: #9a5b00; --bad: #b42318; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 1180px; margin: 0 auto; padding: 32px 20px 64px; }
header.hero { margin-bottom: 24px; }
h1 { margin: 0 0 6px; font-size: clamp(24px, 4vw, 38px); letter-spacing: -0.02em; }
h2 { margin: 34px 0 12px; font-size: 22px; }
h3 { margin: 0; font-size: 18px; }
p { margin: 8px 0; }
a { color: var(--accent); }
code, .mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 0.9em; overflow-wrap: anywhere; }
.subtitle, .muted { color: var(--muted); }
.panel { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 18px; margin: 12px 0; }
.stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
.stat { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 14px; }
.stat strong { display: block; font-size: 28px; line-height: 1.1; }
.stat span { color: var(--muted); font-size: 13px; }
.table-wrap { overflow-x: auto; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; }
table { width: 100%; border-collapse: collapse; }
caption { text-align: left; padding: 12px 14px 0; font-weight: 600; }
th, td { padding: 9px 12px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
th { background: #eef2f9; font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
tr:last-child td { border-bottom: 0; }
.badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 700; border: 1px solid currentColor; }
.sev-critical, .status-open, .priority-P0 { color: var(--bad); }
.sev-high, .priority-P1 { color: #c2410c; }
.sev-medium, .priority-P2 { color: var(--warn); }
.sev-low, .priority-P3 { color: #2f5f8f; }
.sev-informational, .priority-P4, .status-confirmed { color: var(--muted); }
.status-false-positive { color: var(--muted); }
.status-fixed { color: #6a4c00; }
.status-verified { color: var(--ok); }
.integrity-verified { color: var(--ok); }
.integrity-hash-mismatch, .integrity-size-mismatch, .integrity-unsafe-path, .integrity-missing { color: var(--bad); }
.integrity-no-hash, .integrity-unreadable, .integrity-not-checked { color: var(--warn); }
.finding { background: var(--panel); border: 1px solid var(--line); border-left: 5px solid var(--accent); border-radius: 12px; padding: 18px; margin: 14px 0; }
.finding header { display: flex; gap: 10px; align-items: flex-start; flex-wrap: wrap; }
dl.meta { display: grid; grid-template-columns: max-content 1fr; gap: 4px 14px; margin: 12px 0; font-size: 14px; }
dl.meta dt { color: var(--muted); }
dl.meta dd { margin: 0; }
.recommendation { border-left: 3px solid var(--line); padding-left: 12px; }
details summary { cursor: pointer; color: var(--accent); font-weight: 600; }
ul.clean { padding-left: 20px; }
.empty { color: var(--muted); font-style: italic; }
footer { margin-top: 44px; padding-top: 18px; border-top: 1px solid var(--line); color: var(--muted); font-size: 13px; }
@media print { body { background: #fff; } main { max-width: none; padding: 0; } .panel, .stat, .table-wrap, .finding { break-inside: avoid; } }
`;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function code(value: string): string {
  return `<code>${escapeHtml(value)}</code>`;
}

function badge(prefix: string, value: string): string {
  return `<span class="badge ${prefix}-${escapeHtml(value)}">${escapeHtml(value)}</span>`;
}

function renderTable(caption: string, headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const header = headers.map((value) => `<th scope="col">${escapeHtml(value)}</th>`).join('');
  const body = rows
    .map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`)
    .join('');
  return `<div class="table-wrap"><table><caption>${escapeHtml(caption)}</caption><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function stat(value: string, label: string): string {
  return `<div class="stat"><strong>${escapeHtml(value)}</strong><span>${escapeHtml(label)}</span></div>`;
}

export function renderHtmlReport(options: ReportRenderOptions): string {
  const { report } = options;
  const priorities = priorityCounts(report.findings);
  const lifecycle = options.lifecycle;
  const records = new Map((options.lifecycleRecords ?? []).map((record) => [record.finding.id, record]));
  const verification = options.evidenceVerification;
  const sections: string[] = [];

  sections.push(`<header class="hero">
    <h1>Universal Web QA Report</h1>
    <p class="subtitle">Run ${code(report.runId)} · ${escapeHtml(report.status)} · ${escapeHtml(report.baseUrl)}</p>
    <p class="muted">Generated ${escapeHtml(generatedAt(options))}. Automated evidence-based checks only; this report is not a certification.</p>
  </header>`);

  sections.push(`<section>
    <h2>Overview</h2>
    <div class="stat-grid">
      ${stat(String(report.summary.findings), 'findings')}
      ${stat(String(report.summary.audited), 'pages audited')}
      ${stat(String(report.summary.pagesFailed), 'pages failed')}
      ${stat(String(report.evidence.length), 'evidence artifacts')}
      ${stat(verification === undefined ? '-' : `${verification.verified}/${verification.checked}`, 'evidence verified')}
    </div>
    <div class="panel">
      <p><strong>Started:</strong> ${escapeHtml(report.startedAt)} · <strong>Finished:</strong> ${escapeHtml(report.finishedAt)}</p>
      <p><strong>Viewport:</strong> ${escapeHtml(report.viewport.label)} (${report.viewport.width}x${report.viewport.height}) · <strong>Browser:</strong> ${escapeHtml(report.browser.name)} ${escapeHtml(report.browser.version)} · <strong>axe-core:</strong> ${escapeHtml(report.axeCoreVersion ?? 'not recorded')}</p>
      <p><strong>Crawl:</strong> ${report.summary.pages} page(s) visited, max depth ${report.crawl.maxDepth}, max pages ${report.crawl.maxPages}${report.crawl.limitReached ? ', limit reached' : ''}.</p>
    </div>
  </section>`);

  const severityRows = SEVERITY_ORDER.map(
    (severity) => [badge('sev', severity), String(report.summary.bySeverity[severity])],
  );
  const priorityRows = PRIORITY_ORDER.map((priority) => [badge('priority', priority), String(priorities[priority])]);
  sections.push(`<section>
    <h2>Dashboard</h2>
    ${renderTable('Findings by severity', ['Severity', 'Count'], severityRows)}
    ${renderTable('Findings by priority', ['Priority', 'Count'], priorityRows)}
    ${
      lifecycle === undefined
        ? '<p class="empty">No persistent finding store was found for this output directory; statuses are run-local.</p>'
        : `${renderTable(
            'Persistent finding lifecycle',
            ['Status', 'Count'],
            STATUS_ORDER.map((status) => [badge('status', status), String(lifecycle.byStatus[status])]).concat([
              ['<strong>total</strong>', String(lifecycle.total)],
            ]),
          )}
          <p class="muted">Active (open or confirmed): ${lifecycle.active}. Fixed awaiting verification: ${lifecycle.fixedPendingVerification}. Verified: ${lifecycle.verified}. False positive: ${lifecycle.falsePositive}.${lifecycle.lastSeenAt === undefined ? '' : ` Last detection recorded: ${escapeHtml(lifecycle.lastSeenAt)}.`}</p>`
    }
  </section>`);

  sections.push('<section><h2>Findings</h2>');
  if (report.findings.length === 0) {
    sections.push(
      `<p class="empty">${
        report.summary.audited === 0
          ? 'No pages were audited, so no findings could be produced. This is not a pass.'
          : 'No automated accessibility violations were detected on audited pages.'
      }</p>`,
    );
  } else {
    for (const finding of report.findings) {
      const priority = findingPriority(finding);
      const record = records.get(finding.id);
      const meta: string[] = [
        `<dt>ID</dt><dd>${code(finding.id)}</dd>`,
        `<dt>Status</dt><dd>${badge('status', finding.status)}</dd>`,
        `<dt>Severity</dt><dd>${badge('sev', finding.severity)}</dd>`,
        `<dt>Priority</dt><dd>${badge('priority', priority)}</dd>`,
        `<dt>Confidence</dt><dd>${escapeHtml(finding.confidence)}</dd>`,
        `<dt>Category</dt><dd>${escapeHtml(finding.category)}</dd>`,
      ];
      if (finding.url !== undefined) meta.push(`<dt>URL</dt><dd>${code(finding.url)}</dd>`);
      if (finding.tool !== undefined) {
        meta.push(`<dt>Tool</dt><dd>${escapeHtml(finding.tool.id)} ${escapeHtml(finding.tool.version ?? '')}</dd>`);
      }
      if (record !== undefined) {
        meta.push(
          `<dt>Occurrences</dt><dd>${record.occurrences}</dd>`,
          `<dt>First seen</dt><dd>${escapeHtml(record.firstSeenAt)}</dd>`,
          `<dt>Last seen</dt><dd>${escapeHtml(record.lastSeenAt)}</dd>`,
        );
      }
      const evidence =
        finding.evidenceIds.length === 0
          ? '<p class="empty">No evidence was linked to this finding.</p>'
          : `<ul class="clean">${finding.evidenceIds.map((id) => `<li>${code(id)}</li>`).join('')}</ul>`;
      const repro =
        finding.reproSteps.length === 0
          ? '<p class="empty">No reproduction steps were recorded.</p>'
          : `<ol>${finding.reproSteps.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ol>`;
      const history =
        record === undefined || record.history.length <= 1
          ? ''
          : `<details><summary>Lifecycle history</summary><ol>${record.history
              .slice(-10)
              .map((entry) => {
                const from = entry.from === undefined ? '' : `${entry.from} → `;
                const note = entry.note === undefined ? '' : ` — ${escapeHtml(entry.note)}`;
                return `<li>${escapeHtml(entry.at)}: ${escapeHtml(entry.action)} (${escapeHtml(from)}${escapeHtml(entry.to)}, ${escapeHtml(entry.actor)})${note}</li>`;
              })
              .join('')}</ol></details>`;

      sections.push(`<article class="finding">
        <header>${badge('priority', priority)}<h3>${escapeHtml(finding.title)}</h3></header>
        <dl class="meta">${meta.join('')}</dl>
        <p>${escapeHtml(finding.description)}</p>
        <p class="recommendation"><strong>Recommendation:</strong> ${escapeHtml(finding.recommendation)}</p>
        <h4>Reproduction steps</h4>${repro}
        <h4>Evidence</h4>${evidence}
        ${history}
      </article>`);
    }
  }
  sections.push('</section>');

  sections.push('<section><h2>Evidence</h2>');
  if (report.evidence.length === 0) {
    sections.push('<p class="empty">No evidence artifacts were recorded.</p>');
  } else {
    if (verification !== undefined) {
      sections.push(
        `<p class="muted">Integrity: ${verification.verified} of ${verification.checked} artifact(s) verified against recorded SHA-256 hashes.</p>`,
      );
    }
    const rows = report.evidence.map((ref) => {
      const status = evidenceStatus(ref, verification);
      return [
        code(ref.id),
        escapeHtml(ref.kind),
        escapeHtml(ref.description ?? ''),
        code(ref.path),
        ref.sha256 === undefined ? 'not recorded' : code(ref.sha256.slice(0, 12)),
        escapeHtml(formatBytes(ref.sizeBytes)),
        `<span class="integrity-${escapeHtml(status)}">${escapeHtml(status)}</span>`,
        escapeHtml(evidenceLinkedFindingIds(report, ref.id).join(', ')),
      ];
    });
    sections.push(
      renderTable(
        'Evidence artifacts',
        ['ID', 'Kind', 'Description', 'Path', 'SHA-256', 'Size', 'Integrity', 'Linked findings'],
        rows,
      ),
    );
  }
  sections.push('</section>');

  sections.push('<section><h2>Pages</h2>');
  if (report.pages.length === 0) {
    sections.push('<p class="empty">No pages were visited.</p>');
  } else {
    sections.push(
      renderTable(
        'Visited pages',
        ['URL', 'HTTP', 'Depth', 'Audited', 'Violations', 'Incomplete', 'Load ms', 'Links', 'Error'],
        report.pages.map((page) => [
          code(page.url),
          page.httpStatus === undefined ? '-' : String(page.httpStatus),
          String(page.depth),
          page.accessibility.audited ? 'yes' : 'no',
          String(page.accessibility.violations),
          String(page.accessibility.incomplete),
          String(page.loadTimeMs),
          String(page.linksDiscovered),
          escapeHtml(page.error ?? page.accessibility.error ?? ''),
        ]),
      ),
    );
  }
  sections.push('</section>');

  sections.push('<section><h2>Warnings</h2>');
  if (report.warnings.length === 0) {
    sections.push('<p class="empty">No warnings were recorded.</p>');
  } else {
    sections.push(`<ul class="clean">${report.warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join('')}</ul>`);
  }
  sections.push('</section>');

  sections.push(`<section><h2>Scope and limitations</h2><ul class="clean">
    <li>Automated axe-core checks only; passing automated rules is not WCAG conformance.</li>
    <li>One viewport was audited per run. Responsive and cross-browser behavior is not covered.</li>
    <li>Crawling is passive and link-based; forms, menus, authentication, and client-side state are not exercised.</li>
    <li>Page content is untrusted data. Findings and warnings are reproduced for review, not executed.</li>
    <li>Failure to load or audit a page is reported as a failure, never as a pass.</li>
  </ul></section>`);

  sections.push(
    `<footer>Universal Web QA · run ${code(report.runId)} · generated ${escapeHtml(generatedAt(options))}</footer>`,
  );

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<title>Universal Web QA Report — ${escapeHtml(report.runId)}</title>
<style>${STYLES}</style>
</head>
<body>
<main>
${sections.join('\n')}
</main>
</body>
</html>
`;
}
