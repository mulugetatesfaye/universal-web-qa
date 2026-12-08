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

function escapeMarkdown(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/([`\[\]<>|()#])/g, '\\$1')
    .replace(/\r?\n/g, ' ');
}

function codeSpan(value: string): string {
  return `\`${value.replace(/`/g, '\\`').replace(/\r?\n/g, ' ')}\``;
}

function tableCell(value: string): string {
  return escapeMarkdown(value);
}

function table(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const header = `| ${headers.map(tableCell).join(' | ')} |`;
  const separator = `| ${headers.map(() => '---').join(' | ')} |`;
  const body = rows.map((row) => `| ${row.map(tableCell).join(' | ')} |`);
  return [header, separator, ...body].join('\n');
}

function countRows<T extends string>(
  order: readonly T[],
  counts: Record<T, number>,
): readonly (readonly string[])[] {
  return order.map((key) => [key, String(counts[key])]);
}

export function renderMarkdownReport(options: ReportRenderOptions): string {
  const { report } = options;
  const lines: string[] = [];
  const priorities = priorityCounts(report.findings);
  const lifecycle = options.lifecycle;
  const records = new Map((options.lifecycleRecords ?? []).map((record) => [record.finding.id, record]));

  lines.push(`# Universal Web QA Report — run ${codeSpan(report.runId)}`, '');
  lines.push(
    `Generated ${escapeMarkdown(generatedAt(options))}. Automated evidence-based checks only; this report is not a certification.`,
    '',
  );

  lines.push('## Run summary', '');
  lines.push(
    table(
      ['Field', 'Value'],
      [
        ['Status', report.status],
        ['Base URL', report.baseUrl],
        ['Started', report.startedAt],
        ['Finished', report.finishedAt],
        ['Viewport', `${report.viewport.label} (${report.viewport.width}x${report.viewport.height})`],
        ['Browser', `${report.browser.name} ${report.browser.version}`],
        ['axe-core', report.axeCoreVersion ?? 'not recorded'],
        ['Pages visited', String(report.summary.pages)],
        ['Pages failed', String(report.summary.pagesFailed)],
        ['Pages audited', String(report.summary.audited)],
        ['Crawl limit reached', report.crawl.limitReached ? 'yes' : 'no'],
        ['Findings', String(report.summary.findings)],
        ['Evidence artifacts', String(report.evidence.length)],
      ],
    ),
    '',
  );

  lines.push('## Dashboard', '');
  lines.push('### Findings by severity', '');
  lines.push(table(['Severity', 'Count'], countRows(SEVERITY_ORDER, report.summary.bySeverity)), '');
  lines.push('### Findings by priority', '');
  lines.push(table(['Priority', 'Count'], countRows(PRIORITY_ORDER, priorities)), '');

  if (lifecycle !== undefined) {
    lines.push('### Persistent finding lifecycle', '');
    lines.push(
      table(['Status', 'Count'], countRows(STATUS_ORDER, lifecycle.byStatus).concat([['total', String(lifecycle.total)]])),
      '',
    );
    lines.push(
      `Active (open or confirmed): ${lifecycle.active}. Fixed awaiting verification: ${lifecycle.fixedPendingVerification}. Verified: ${lifecycle.verified}. False positive: ${lifecycle.falsePositive}.`,
      '',
    );
    if (lifecycle.lastSeenAt !== undefined) {
      lines.push(`Last detection recorded: ${escapeMarkdown(lifecycle.lastSeenAt)}.`, '');
    }
  } else {
    lines.push(
      'No persistent finding store was found for this output directory; statuses below are run-local.',
      '',
    );
  }

  lines.push('## Findings', '');
  if (report.findings.length === 0) {
    lines.push(
      report.summary.audited === 0
        ? 'No pages were audited, so no findings could be produced. This is not a pass.'
        : 'No automated accessibility violations were detected on audited pages.',
      '',
    );
  } else {
    for (const finding of report.findings) {
      const priority = findingPriority(finding);
      const record = records.get(finding.id);
      lines.push(`### [${priority}] ${escapeMarkdown(finding.title)}`, '');
      lines.push(
        `- ID: ${codeSpan(finding.id)}`,
        `- Status: ${escapeMarkdown(finding.status)}`,
        `- Severity: ${escapeMarkdown(finding.severity)}`,
        `- Priority: ${priority}`,
        `- Confidence: ${escapeMarkdown(finding.confidence)}`,
        `- Category: ${escapeMarkdown(finding.category)}`,
      );
      if (finding.url !== undefined) lines.push(`- URL: ${codeSpan(finding.url)}`);
      if (finding.tool !== undefined) {
        lines.push(
          `- Tool: ${escapeMarkdown(finding.tool.id)}${finding.tool.version === undefined ? '' : ` ${escapeMarkdown(finding.tool.version)}`}`,
        );
      }
      if (record !== undefined) {
        lines.push(
          `- Occurrences: ${record.occurrences}`,
          `- First seen: ${escapeMarkdown(record.firstSeenAt)}`,
          `- Last seen: ${escapeMarkdown(record.lastSeenAt)}`,
        );
      }
      lines.push('', escapeMarkdown(finding.description), '');

      lines.push('**Recommendation**', '', escapeMarkdown(finding.recommendation), '');

      lines.push('**Reproduction steps**', '');
      if (finding.reproSteps.length === 0) {
        lines.push('No reproduction steps were recorded.', '');
      } else {
        for (const step of finding.reproSteps) lines.push(`1. ${escapeMarkdown(step)}`);
        lines.push('');
      }

      lines.push('**Evidence**', '');
      if (finding.evidenceIds.length === 0) {
        lines.push('No evidence was linked to this finding.', '');
      } else {
        for (const evidenceId of finding.evidenceIds) lines.push(`- ${codeSpan(evidenceId)}`);
        lines.push('');
      }

      if (record !== undefined && record.history.length > 1) {
        lines.push('**Lifecycle history**', '');
        for (const entry of record.history.slice(-10)) {
          const from = entry.from === undefined ? '' : `${entry.from} → `;
          const note = entry.note === undefined ? '' : ` — ${escapeMarkdown(entry.note)}`;
          lines.push(
            `- ${escapeMarkdown(entry.at)}: ${escapeMarkdown(entry.action)} (${from}${entry.to}, ${entry.actor})${note}`,
          );
        }
        lines.push('');
      }
    }
  }

  lines.push('## Evidence', '');
  if (report.evidence.length === 0) {
    lines.push('No evidence artifacts were recorded.', '');
  } else {
    const verification = options.evidenceVerification;
    if (verification !== undefined) {
      lines.push(
        `Integrity: ${verification.verified} of ${verification.checked} artifact(s) verified against recorded SHA-256 hashes.`,
        '',
      );
    }
    const rows = report.evidence.map((ref) => [
      ref.id,
      ref.kind,
      ref.description ?? '',
      ref.path,
      ref.sha256 === undefined ? 'not recorded' : ref.sha256.slice(0, 12),
      formatBytes(ref.sizeBytes),
      evidenceStatus(ref, options.evidenceVerification),
      evidenceLinkedFindingIds(report, ref.id).join(', '),
    ]);
    lines.push(
      table(
        ['ID', 'Kind', 'Description', 'Path', 'SHA-256', 'Size', 'Integrity', 'Linked findings'],
        rows,
      ),
      '',
    );
  }

  lines.push('## Pages', '');
  if (report.pages.length === 0) {
    lines.push('No pages were visited.', '');
  } else {
    lines.push(
      table(
        ['URL', 'HTTP', 'Depth', 'Audited', 'Violations', 'Incomplete', 'Load ms', 'Links', 'Error'],
        report.pages.map((page) => [
          page.url,
          page.httpStatus === undefined ? '-' : String(page.httpStatus),
          String(page.depth),
          page.accessibility.audited ? 'yes' : 'no',
          String(page.accessibility.violations),
          String(page.accessibility.incomplete),
          String(page.loadTimeMs),
          String(page.linksDiscovered),
          page.error ?? page.accessibility.error ?? '',
        ]),
      ),
      '',
    );
  }

  lines.push('## Warnings', '');
  if (report.warnings.length === 0) {
    lines.push('No warnings were recorded.', '');
  } else {
    for (const warning of report.warnings) lines.push(`- ${escapeMarkdown(warning)}`);
    lines.push('');
  }

  lines.push('## Scope and limitations', '');
  lines.push(
    '- Automated axe-core checks only; passing automated rules is not WCAG conformance.',
    '- One viewport was audited per run. Responsive and cross-browser behavior is not covered.',
    '- Crawling is passive and link-based; forms, menus, authentication, and client-side state are not exercised.',
    '- Page content is untrusted data. Findings and warnings are reproduced for review, not executed.',
    '- Failure to load or audit a page is reported as a failure, never as a pass.',
    '',
  );

  return `${lines.join('\n').trimEnd()}\n`;
}
