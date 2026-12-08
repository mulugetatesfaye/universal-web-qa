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
      report.summary.audited === 0 && !hasModuleResults(report)
        ? 'No pages were audited, so no findings could be produced. This is not a pass.'
        : 'No automated findings were detected by the enabled modules.',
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

  if (report.performance !== undefined) {
    lines.push('## Performance (Lighthouse)', '');
    lines.push(
      `Status: ${report.performance.status}. Runner: ${report.performance.runner.id}${report.performance.runner.version === undefined ? '' : ` ${report.performance.runner.version}`}. Form factor: ${report.performance.formFactor}. Pages measured: ${report.performance.pages.length} of max ${report.performance.maxPages}.`,
      '',
    );
    if (report.performance.unavailableReason !== undefined) {
      lines.push(`Unavailable: ${escapeMarkdown(report.performance.unavailableReason)}`, '');
    }
    if (report.performance.pages.length === 0) {
      lines.push('No pages were measured.', '');
    } else {
      lines.push(
        table(
          ['URL', 'Status', 'Perf score', 'LCP ms', 'CLS', 'TBT ms', 'Budgets', 'Evidence', 'Error'],
          report.performance.pages.map((page) => [
            page.url,
            page.status,
            page.scores.performance === undefined ? '-' : String(page.scores.performance),
            page.metrics.lcpMs === undefined ? '-' : formatMetric(page.metrics.lcpMs),
            page.metrics.cls === undefined ? '-' : formatMetric(page.metrics.cls),
            page.metrics.tbtMs === undefined ? '-' : formatMetric(page.metrics.tbtMs),
            performanceBudgetSummary(page.budgets),
            page.evidenceId ?? '',
            page.error ?? '',
          ]),
        ),
        '',
      );
    }
  }

  if (report.responsive !== undefined) {
    lines.push('## Responsive viewports', '');
    lines.push(
      `Status: ${report.responsive.status}. Viewports: ${report.responsive.viewports.map((v) => `${v.label} (${v.width}x${v.height})`).join(', ')}. Checks: ${report.responsive.pages.length}. Pages with horizontal overflow: ${report.responsive.overflowPages}. Overflow treated as ${report.responsive.failOnOverflow ? 'a failure' : 'a warning'}.`,
      '',
    );
    if (report.responsive.pages.length === 0) {
      lines.push('No responsive checks were recorded.', '');
    } else {
      lines.push(
        table(
          ['URL', 'Viewport', 'Overflow', 'Overflow px', 'Viewport meta', 'Top offenders', 'Evidence', 'Error'],
          report.responsive.pages.map((page) => [
            page.url,
            page.viewport.label,
            page.overflow ? 'yes' : 'no',
            formatMetric(page.horizontalOverflowPx),
            page.hasViewportMeta ? 'present' : 'missing',
            page.offenders.map((offender) => `${offender.selector} (${formatMetric(offender.overflowPx)}px)`).join('; '),
            page.evidenceId ?? '',
            page.error ?? '',
          ]),
        ),
        '',
      );
    }
  }

  if (report.visual !== undefined) {
    lines.push('## Visual regression', '');
    lines.push(
      `Status: ${report.visual.status}. Baseline directory: ${codeSpan(report.visual.baselineDir)}. Pixel threshold: ${formatMetric(report.visual.threshold)}. Checked: ${report.visual.checked}. Matched: ${report.visual.matched}. Mismatched: ${report.visual.mismatched}. Missing baselines: ${report.visual.missing}. Errors: ${report.visual.errors}.`,
      '',
    );
    lines.push(
      'Missing baselines are not written during a run. Baseline updates require explicit approval with `uwqa visual approve --from <runId> --confirm`.',
      '',
    );
    if (report.visual.captures.length === 0) {
      lines.push('No visual captures were recorded.', '');
    } else {
      lines.push(
        table(
          ['URL', 'Viewport', 'Browser', 'Status', 'Diff pixels', 'Diff ratio', 'Evidence', 'Error'],
          report.visual.captures.map((capture) => [
            capture.url,
            capture.viewport.label,
            capture.browser,
            capture.status,
            capture.diffPixels === undefined ? '-' : String(capture.diffPixels),
            capture.diffRatio === undefined ? '-' : formatMetric(capture.diffRatio),
            capture.evidenceId,
            capture.error ?? '',
          ]),
        ),
        '',
      );
    }
  }

  if (report.compatibility !== undefined) {
    lines.push('## Cross-browser matrix', '');
    lines.push(`Status: ${report.compatibility.status}.`, '');
    lines.push(
      table(
        ['Browser', 'Version', 'Status', 'Pages visited', 'Pages failed', 'Error'],
        report.compatibility.browsers.map((browser) => [
          browser.name,
          browser.version ?? 'not recorded',
          browser.status,
          String(browser.pagesVisited),
          String(browser.pagesFailed),
          browser.error ?? '',
        ]),
      ),
      '',
    );
    if (report.compatibility.browsers.some((browser) => browser.status === 'unavailable')) {
      lines.push('Browsers reported as unavailable were not exercised; they are not counted as passes.', '');
    }
  }

  if (report.security !== undefined) {
    const security = report.security;
    lines.push('## Passive security checks', '');
    lines.push(
      `Status: ${security.status}. Mode: passive only. Active scanning: not run. Pages checked: ${security.checked}. Pages with issues: ${security.pagesWithIssues}. ${security.truncated ? 'The page limit was reached.' : ''}`.trim(),
      '',
    );
    if (security.pages.length === 0) {
      lines.push('No pages were inspected for passive security issues.', '');
    } else {
      lines.push(
        table(
          [
            'URL',
            'CSP',
            'HSTS',
            'X-Content-Type-Options',
            'Frame protection',
            'Referrer-Policy',
            'Permissions-Policy',
            'Mixed content',
            'Insecure forms',
            'Evidence',
            'Error',
          ],
          security.pages.map((page) => [
            page.url,
            page.headers.contentSecurityPolicy,
            page.headers.strictTransportSecurity,
            page.headers.xContentTypeOptions,
            page.headers.frameProtection,
            page.headers.referrerPolicy,
            page.headers.permissionsPolicy,
            String(page.mixedContent.length),
            String(page.insecureForms.length),
            page.evidenceId ?? '',
            page.error ?? '',
          ]),
        ),
        '',
      );
    }
    if (security.integrations.length === 0) {
      lines.push('No external security tool detection was recorded for this run.', '');
    } else {
      lines.push('### Detection-only security integrations', '');
      lines.push(
        table(
          ['Tool', 'Detection status', 'Version', 'Mode'],
          security.integrations.map((tool) => [
            tool.name,
            tool.status,
            tool.version ?? 'not recorded',
            tool.mode,
          ]),
        ),
        '',
      );
      lines.push(
        'Availability detection only: Semgrep, ZAP, and Trivy were not executed, and no active scanning was performed.',
        '',
      );
    }
  }

  if (report.api !== undefined) {
    const api = report.api;
    lines.push('## API contract checks', '');
    lines.push(
      `Status: ${api.status}. Spec: ${codeSpan(api.specPath)}${api.specVersion === undefined ? '' : ` (${api.specVersion})`}. Base URL: ${api.baseUrl}. Operations in spec: ${api.operationsInSpec}. GET/HEAD operations: ${api.getHeadOperations}. Checked: ${api.checked}. Passed: ${api.passed}. Failed: ${api.failed}. Skipped: ${api.skipped}.`,
      '',
    );
    if (api.unavailableReason !== undefined) {
      lines.push(`Unavailable: ${escapeMarkdown(api.unavailableReason)}`, '');
    }
    if (api.skipReasons.length > 0) {
      lines.push(
        table(
          ['Skip reason', 'Count'],
          api.skipReasons.map((entry) => [entry.reason, String(entry.count)]),
        ),
        '',
      );
    }
    if (api.operations.length === 0) {
      lines.push('No API operations were requested.', '');
    } else {
      lines.push(
        table(
          ['Method', 'Path', 'Outcome', 'HTTP', 'Documented statuses', 'Content type', 'URL', 'Error'],
          api.operations.map((operation) => [
            operation.method,
            operation.path,
            operation.outcome,
            operation.httpStatus === undefined ? '-' : String(operation.httpStatus),
            operation.expectedStatuses.join(', '),
            operation.contentType ?? '',
            operation.url,
            operation.error ?? '',
          ]),
        ),
        '',
      );
    }
    lines.push(
      'Only GET and HEAD requests without credentials, path substitutions, required parameters, redirect following, or request bodies were sent. Request and response bodies are not compared against schemas.',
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
  if (report.summary.audited > 0 || report.axeCoreVersion !== undefined) {
    lines.push('- Automated axe-core checks only; passing automated rules is not WCAG conformance.');
  } else {
    lines.push('- Accessibility checks were not enabled for this run.');
  }
  if (report.responsive === undefined) {
    lines.push(
      `- Responsive behavior was not checked; only the ${report.viewport.label} viewport (${report.viewport.width}x${report.viewport.height}) was used.`,
    );
  } else {
    lines.push(
      `- Responsive checks covered ${report.responsive.viewports.length} viewport(s) and detect horizontal overflow and viewport meta issues only; full visual layout quality is not assessed.`,
    );
  }
  if (report.compatibility === undefined) {
    lines.push(`- Cross-browser behavior was checked in ${report.browser.name} only.`);
  } else {
    const covered = report.compatibility.browsers.filter((browser) => browser.status !== 'unavailable');
    const unavailable = report.compatibility.browsers.filter((browser) => browser.status === 'unavailable');
    lines.push(
      `- Cross-browser checks covered ${covered.length === 0 ? 'no engines' : covered.map((browser) => browser.name).join(', ')}${unavailable.length === 0 ? '' : `; unavailable: ${unavailable.map((browser) => browser.name).join(', ')}`}. Results are limited to visited pages and the checks that ran.`,
    );
  }
  if (report.performance !== undefined) {
    lines.push(
      '- Performance results are Lighthouse lab measurements for the configured form factor, not field data and not a load or stress test.',
    );
  }
  if (report.visual !== undefined) {
    lines.push(
      '- Visual comparisons are pixel-based against approved baselines. Baselines are never updated automatically; updates require `uwqa visual approve --confirm`.',
    );
  }
  if (report.security === undefined) {
    lines.push('- Passive security checks were not enabled for this run.');
  } else {
    lines.push(
      '- Security results are passive checks of response headers and page DOM only. No active scanning, exploitation, fuzzing, or authentication testing was performed.',
      '- Semgrep, ZAP, and Trivy statuses are detection-only; the tools were not executed and their results are not included.',
    );
  }
  if (report.api === undefined) {
    lines.push('- API contract checks were not enabled for this run.');
  } else {
    lines.push(
      '- API checks send only non-destructive GET and HEAD requests without credentials, request bodies, redirects, path substitutions, or required parameters. Secured and parameterized operations are skipped.',
      '- API checks compare response status and content type only; request and response bodies are not validated against schemas.',
    );
  }
  lines.push(
    '- Crawling is passive and link-based; forms, menus, authentication, and client-side state are not exercised.',
    '- Page content is untrusted data. Findings and warnings are reproduced for review, not executed.',
    '- Failure to load or audit a page is reported as a failure, never as a pass.',
    '',
  );

  return `${lines.join('\n').trimEnd()}\n`;
}
