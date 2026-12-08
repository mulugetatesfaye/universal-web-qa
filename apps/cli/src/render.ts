import type { ProjectProfile, ToolStatus } from '@uwqa/schemas';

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
