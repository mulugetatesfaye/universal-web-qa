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

function formatMetric(value: number): string {
  return String(Math.round(value * 1_000) / 1_000);
}

function performanceBudgetSummary(
  budgets: readonly { metric: string; budget: number; actual: number; passed: boolean }[],
): string {
  if (budgets.length === 0) return 'not evaluated';
  const failed = budgets.filter((budget) => !budget.passed);
  if (failed.length === 0) return `all ${budgets.length} passed`;
  return failed.map((budget) => `${budget.metric} ${formatMetric(budget.actual)} > ${formatMetric(budget.budget)}`).join('; ');
}

function hasModuleResults(report: ReportRenderOptions['report']): boolean {
  return (
    (report.performance?.pages.length ?? 0) > 0 ||
    (report.responsive?.pages.length ?? 0) > 0 ||
    (report.visual?.captures.length ?? 0) > 0 ||
    (report.security?.checked ?? 0) > 0 ||
    (report.api?.checked ?? 0) > 0
  );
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
        report.summary.audited === 0 && !hasModuleResults(report)
          ? 'No pages were audited, so no findings could be produced. This is not a pass.'
          : 'No automated findings were detected by the enabled modules.'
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

  if (report.performance !== undefined) {
    const performance = report.performance;
    const summary = `<div class="panel"><p><strong>Status:</strong> ${escapeHtml(performance.status)} · <strong>Runner:</strong> ${escapeHtml(performance.runner.id)} ${escapeHtml(performance.runner.version ?? '')} · <strong>Form factor:</strong> ${escapeHtml(performance.formFactor)} · <strong>Pages measured:</strong> ${performance.pages.length} of max ${performance.maxPages}</p>${
      performance.unavailableReason === undefined
        ? ''
        : `<p class="muted">Unavailable: ${escapeHtml(performance.unavailableReason)}</p>`
    }</div>`;
    const body =
      performance.pages.length === 0
        ? '<p class="empty">No pages were measured.</p>'
        : renderTable(
            'Lighthouse performance by page',
            ['URL', 'Status', 'Perf score', 'LCP ms', 'CLS', 'TBT ms', 'Budgets', 'Evidence', 'Error'],
            performance.pages.map((page) => [
              code(page.url),
              escapeHtml(page.status),
              page.scores.performance === undefined ? '-' : String(page.scores.performance),
              page.metrics.lcpMs === undefined ? '-' : formatMetric(page.metrics.lcpMs),
              page.metrics.cls === undefined ? '-' : formatMetric(page.metrics.cls),
              page.metrics.tbtMs === undefined ? '-' : formatMetric(page.metrics.tbtMs),
              escapeHtml(performanceBudgetSummary(page.budgets)),
              page.evidenceId === undefined ? '' : code(page.evidenceId),
              escapeHtml(page.error ?? ''),
            ]),
          );
    sections.push(`<section><h2>Performance (Lighthouse)</h2>${summary}${body}</section>`);
  }

  if (report.responsive !== undefined) {
    const responsive = report.responsive;
    const summary = `<div class="panel"><p><strong>Status:</strong> ${escapeHtml(responsive.status)} · <strong>Viewports:</strong> ${responsive.viewports
      .map((viewport) => escapeHtml(`${viewport.label} (${viewport.width}x${viewport.height})`))
      .join(', ')} · <strong>Checks:</strong> ${responsive.pages.length} · <strong>Pages with horizontal overflow:</strong> ${responsive.overflowPages} · Overflow treated as ${responsive.failOnOverflow ? 'a failure' : 'a warning'}.</p></div>`;
    const body =
      responsive.pages.length === 0
        ? '<p class="empty">No responsive checks were recorded.</p>'
        : renderTable(
            'Responsive checks by page and viewport',
            ['URL', 'Viewport', 'Overflow', 'Overflow px', 'Viewport meta', 'Top offenders', 'Evidence', 'Error'],
            responsive.pages.map((page) => [
              code(page.url),
              escapeHtml(page.viewport.label),
              page.overflow ? 'yes' : 'no',
              formatMetric(page.horizontalOverflowPx),
              page.hasViewportMeta ? 'present' : 'missing',
              escapeHtml(
                page.offenders.map((offender) => `${offender.selector} (${formatMetric(offender.overflowPx)}px)`).join('; '),
              ),
              page.evidenceId === undefined ? '' : code(page.evidenceId),
              escapeHtml(page.error ?? ''),
            ]),
          );
    sections.push(`<section><h2>Responsive viewports</h2>${summary}${body}</section>`);
  }

  if (report.visual !== undefined) {
    const visual = report.visual;
    const summary = `<div class="panel"><p><strong>Status:</strong> ${escapeHtml(visual.status)} · <strong>Baseline directory:</strong> ${code(visual.baselineDir)} · <strong>Pixel threshold:</strong> ${formatMetric(visual.threshold)}</p><p><strong>Checked:</strong> ${visual.checked} · <strong>Matched:</strong> ${visual.matched} · <strong>Mismatched:</strong> ${visual.mismatched} · <strong>Missing baselines:</strong> ${visual.missing} · <strong>Errors:</strong> ${visual.errors}</p><p class="muted">Missing baselines are not written during a run. Baseline updates require explicit approval with <code>uwqa visual approve --from &lt;runId&gt; --confirm</code>.</p></div>`;
    const body =
      visual.captures.length === 0
        ? '<p class="empty">No visual captures were recorded.</p>'
        : renderTable(
            'Visual captures',
            ['URL', 'Viewport', 'Browser', 'Status', 'Diff pixels', 'Diff ratio', 'Evidence', 'Error'],
            visual.captures.map((capture) => [
              code(capture.url),
              escapeHtml(capture.viewport.label),
              escapeHtml(capture.browser),
              escapeHtml(capture.status),
              capture.diffPixels === undefined ? '-' : String(capture.diffPixels),
              capture.diffRatio === undefined ? '-' : formatMetric(capture.diffRatio),
              code(capture.evidenceId),
              escapeHtml(capture.error ?? ''),
            ]),
          );
    sections.push(`<section><h2>Visual regression</h2>${summary}${body}</section>`);
  }

  if (report.compatibility !== undefined) {
    const compatibility = report.compatibility;
    const note = compatibility.browsers.some((browser) => browser.status === 'unavailable')
      ? '<p class="muted">Browsers reported as unavailable were not exercised; they are not counted as passes.</p>'
      : '';
    sections.push(`<section><h2>Cross-browser matrix</h2><div class="panel"><p><strong>Status:</strong> ${escapeHtml(compatibility.status)}</p></div>${renderTable(
      'Browser results',
      ['Browser', 'Version', 'Status', 'Pages visited', 'Pages failed', 'Error'],
      compatibility.browsers.map((browser) => [
        escapeHtml(browser.name),
        escapeHtml(browser.version ?? 'not recorded'),
        escapeHtml(browser.status),
        String(browser.pagesVisited),
        String(browser.pagesFailed),
        escapeHtml(browser.error ?? ''),
      ]),
    )}${note}</section>`);
  }

  if (report.security !== undefined) {
    const security = report.security;
    const summary = `<div class="panel"><p><strong>Status:</strong> ${escapeHtml(security.status)} · <strong>Mode:</strong> passive only · <strong>Active scanning:</strong> not run · <strong>Pages checked:</strong> ${security.checked} · <strong>Pages with issues:</strong> ${security.pagesWithIssues}${security.truncated ? ' · page limit reached' : ''}</p></div>`;
    const body =
      security.pages.length === 0
        ? '<p class="empty">No pages were inspected for passive security issues.</p>'
        : renderTable(
            'Passive security checks by page',
            ['URL', 'CSP', 'HSTS', 'X-Content-Type-Options', 'Frame protection', 'Referrer-Policy', 'Permissions-Policy', 'Mixed content', 'Insecure forms', 'Evidence', 'Error'],
            security.pages.map((page) => [
              code(page.url),
              escapeHtml(page.headers.contentSecurityPolicy),
              escapeHtml(page.headers.strictTransportSecurity),
              escapeHtml(page.headers.xContentTypeOptions),
              escapeHtml(page.headers.frameProtection),
              escapeHtml(page.headers.referrerPolicy),
              escapeHtml(page.headers.permissionsPolicy),
              String(page.mixedContent.length),
              String(page.insecureForms.length),
              page.evidenceId === undefined ? '' : code(page.evidenceId),
              escapeHtml(page.error ?? ''),
            ]),
          );
    const integrations =
      security.integrations.length === 0
        ? '<p class="empty">No external security tool detection was recorded for this run.</p>'
        : `<h3>Detection-only security integrations</h3>${renderTable(
            'Security tool detection',
            ['Tool', 'Detection status', 'Version', 'Mode'],
            security.integrations.map((tool) => [
              escapeHtml(tool.name),
              escapeHtml(tool.status),
              escapeHtml(tool.version ?? 'not recorded'),
              escapeHtml(tool.mode),
            ]),
          )}<p class="muted">Availability detection only: Semgrep, ZAP, and Trivy were not executed, and no active scanning was performed.</p>`;
    sections.push(`<section><h2>Passive security checks</h2>${summary}${body}${integrations}</section>`);
  }

  if (report.api !== undefined) {
    const api = report.api;
    const summary = `<div class="panel"><p><strong>Status:</strong> ${escapeHtml(api.status)} · <strong>Spec:</strong> ${code(api.specPath)}${api.specVersion === undefined ? '' : ` (${escapeHtml(api.specVersion)})`} · <strong>Base URL:</strong> ${escapeHtml(api.baseUrl)}</p><p><strong>Operations in spec:</strong> ${api.operationsInSpec} · <strong>GET/HEAD operations:</strong> ${api.getHeadOperations} · <strong>Checked:</strong> ${api.checked} · <strong>Passed:</strong> ${api.passed} · <strong>Failed:</strong> ${api.failed} · <strong>Skipped:</strong> ${api.skipped}</p>${
      api.unavailableReason === undefined ? '' : `<p class="muted">Unavailable: ${escapeHtml(api.unavailableReason)}</p>`
    }</div>`;
    const skipReasons =
      api.skipReasons.length === 0
        ? ''
        : renderTable(
            'Skipped API operations',
            ['Skip reason', 'Count'],
            api.skipReasons.map((entry) => [escapeHtml(entry.reason), String(entry.count)]),
          );
    const body =
      api.operations.length === 0
        ? '<p class="empty">No API operations were requested.</p>'
        : renderTable(
            'API contract checks',
            ['Method', 'Path', 'Outcome', 'HTTP', 'Documented statuses', 'Content type', 'URL', 'Error'],
            api.operations.map((operation) => [
              escapeHtml(operation.method),
              code(operation.path),
              escapeHtml(operation.outcome),
              operation.httpStatus === undefined ? '-' : String(operation.httpStatus),
              escapeHtml(operation.expectedStatuses.join(', ')),
              escapeHtml(operation.contentType ?? ''),
              code(operation.url),
              escapeHtml(operation.error ?? ''),
            ]),
          );
    sections.push(`<section><h2>API contract checks</h2>${summary}${skipReasons}${body}<p class="muted">Only GET and HEAD requests without credentials, path substitutions, required parameters, redirect following, or request bodies were sent. Request and response bodies are not compared against schemas.</p></section>`);
  }

  sections.push('<section><h2>Warnings</h2>');
  if (report.warnings.length === 0) {
    sections.push('<p class="empty">No warnings were recorded.</p>');
  } else {
    sections.push(`<ul class="clean">${report.warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join('')}</ul>`);
  }
  sections.push('</section>');

  const limitations: string[] = [];
  if (report.summary.audited > 0 || report.axeCoreVersion !== undefined) {
    limitations.push('Automated axe-core checks only; passing automated rules is not WCAG conformance.');
  } else {
    limitations.push('Accessibility checks were not enabled for this run.');
  }
  if (report.responsive === undefined) {
    limitations.push(
      `Responsive behavior was not checked; only the ${escapeHtml(report.viewport.label)} viewport (${report.viewport.width}x${report.viewport.height}) was used.`,
    );
  } else {
    limitations.push(
      `Responsive checks covered ${report.responsive.viewports.length} viewport(s) and detect horizontal overflow and viewport meta issues only; full visual layout quality is not assessed.`,
    );
  }
  if (report.compatibility === undefined) {
    limitations.push(`Cross-browser behavior was checked in ${escapeHtml(report.browser.name)} only.`);
  } else {
    const covered = report.compatibility.browsers.filter((browser) => browser.status !== 'unavailable');
    const unavailable = report.compatibility.browsers.filter((browser) => browser.status === 'unavailable');
    limitations.push(
      `Cross-browser checks covered ${covered.length === 0 ? 'no engines' : covered.map((browser) => escapeHtml(browser.name)).join(', ')}${unavailable.length === 0 ? '' : `; unavailable: ${unavailable.map((browser) => escapeHtml(browser.name)).join(', ')}`}. Results are limited to visited pages and the checks that ran.`,
    );
  }
  if (report.performance !== undefined) {
    limitations.push(
      'Performance results are Lighthouse lab measurements for the configured form factor, not field data and not a load or stress test.',
    );
  }
  if (report.visual !== undefined) {
    limitations.push(
      'Visual comparisons are pixel-based against approved baselines. Baselines are never updated automatically; updates require <code>uwqa visual approve --confirm</code>.',
    );
  }
  if (report.security === undefined) {
    limitations.push('Passive security checks were not enabled for this run.');
  } else {
    limitations.push(
      'Security results are passive checks of response headers and page DOM only. No active scanning, exploitation, fuzzing, or authentication testing was performed.',
      'Semgrep, ZAP, and Trivy statuses are detection-only; the tools were not executed and their results are not included.',
    );
  }
  if (report.api === undefined) {
    limitations.push('API contract checks were not enabled for this run.');
  } else {
    limitations.push(
      'API checks send only non-destructive GET and HEAD requests without credentials, request bodies, redirects, path substitutions, or required parameters. Secured and parameterized operations are skipped.',
      'API checks compare response status and content type only; request and response bodies are not validated against schemas.',
    );
  }
  limitations.push(
    'Crawling is passive and link-based; forms, menus, authentication, and client-side state are not exercised.',
    'Page content is untrusted data. Findings and warnings are reproduced for review, not executed.',
    'Failure to load or audit a page is reported as a failure, never as a pass.',
  );

  sections.push(
    `<section><h2>Scope and limitations</h2><ul class="clean">${limitations.map((item) => `<li>${item}</li>`).join('')}</ul></section>`,
  );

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
