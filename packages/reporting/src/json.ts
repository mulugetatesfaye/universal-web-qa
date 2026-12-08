import type { RunReport } from '@uwqa/schemas';

export function renderJsonReport(report: RunReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}
