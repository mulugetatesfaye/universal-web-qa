import type { ProjectProfile, RunReport, ToolStatus } from '@uwqa/schemas';

export function renderProjectProfile(profile: ProjectProfile): string {
  const lines: string[] = [
    `Project: ${profile.name ?? '(unnamed)'}`,
    `Root: ${profile.root}`,
    `Framework: ${profile.framework.id} (confidence: ${profile.framework.confidence})`,
    `Languages: ${profile.languages.join(', ') || 'none detected'}`,
    `Runtime: ${profile.runtime ?? 'unknown'}`,
    `Package manager: ${profile.packageManager ?? 'unknown'}`,
    `Route hints: ${profile.routeHints.length}${profile.routeInventoryComplete ? '' : ' (incomplete inventory)'}`,
    `Scripts: ${Object.keys(profile.scripts).length}`,
    `Environment variable names: ${profile.envVarNames.length}`,
    `API specs: ${profile.apiSpecs.length}`,
    `CI workflows: ${profile.ciWorkflows.length}`,
    `Test frameworks: ${profile.testFrameworks.join(', ') || 'none detected'}`,
  ];

  if (profile.framework.evidence.length > 0) {
    lines.push(`Framework evidence: ${profile.framework.evidence.join('; ')}`);
  }

  if (profile.routeHints.length > 0) {
    lines.push('', 'Route hints (static heuristics):');
    for (const hint of profile.routeHints.slice(0, 20)) {
      lines.push(`  [${hint.kind}] ${hint.path}`);
    }
    if (profile.routeHints.length > 20) {
      lines.push(`  … ${profile.routeHints.length - 20} more (use --format json)`);
    }
  }

  if (profile.warnings.length > 0) {
    lines.push('', 'Warnings:');
    for (const warning of profile.warnings) lines.push(`  - ${warning}`);
  }

  return `${lines.join('\n')}\n`;
}

export function renderRunSummary(report: RunReport, reportPath: string): string {
  const { summary, crawl } = report;
  const lines: string[] = [
    `Run: ${report.runId}`,
    `Status: ${report.status}`,
    `Base URL: ${report.baseUrl}`,
    `Viewport: ${report.viewport.label} (${report.viewport.width}x${report.viewport.height})`,
    `Browser: ${report.browser.name} ${report.browser.version}${report.axeCoreVersion === undefined ? '' : `, axe-core ${report.axeCoreVersion}`}`,
    `Pages: ${summary.pages} visited, ${crawl.pagesFailed} failed, ${summary.audited} audited${crawl.limitReached ? ' (crawl limit reached)' : ''}`,
    `Findings: ${summary.findings} (critical ${summary.bySeverity.critical}, high ${summary.bySeverity.high}, medium ${summary.bySeverity.medium}, low ${summary.bySeverity.low}, informational ${summary.bySeverity.informational})`,
    `Evidence: ${report.evidence.length} artifact(s)`,
    `Report: ${reportPath}`,
  ];

  if (report.warnings.length > 0) {
    lines.push('', 'Warnings:');
    for (const warning of report.warnings) lines.push(`  - ${warning}`);
  }

  if (summary.audited === 0) {
    lines.push('', 'No pages were audited; no accessibility conclusions can be drawn.');
  } else if (report.findings.length === 0) {
    lines.push('', 'No automated accessibility violations were detected on audited pages.');
  } else {
    lines.push('', 'Findings (automated checks only):');
    for (const finding of report.findings.slice(0, 20)) {
      const url = finding.url === undefined ? '' : ` — ${finding.url}`;
      lines.push(`  [${finding.severity}] ${finding.title}${url}`);
    }
    if (report.findings.length > 20) {
      lines.push(`  … ${report.findings.length - 20} more (see the JSON report)`);
    }
  }

  return `${lines.join('\n')}\n`;
}

export function renderToolTable(statuses: readonly ToolStatus[]): string {
  const headers = ['ID', 'STATUS', 'VERSION', 'CATEGORY', 'LICENSE'];
  const rows = statuses.map((status) => [
    status.id,
    status.status,
    status.version ?? '-',
    status.category,
    status.license ?? '-',
  ]);
  const widths = headers.map((header, column) =>
    Math.max(header.length, ...rows.map((row) => (row[column] ?? '').length)),
  );
  const renderRow = (cells: readonly string[]): string =>
    cells.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join('  ').trimEnd();

  const separator = widths.map((width) => '-'.repeat(width)).join('  ');
  return `${[renderRow(headers), separator, ...rows.map(renderRow)].join('\n')}\n`;
}
