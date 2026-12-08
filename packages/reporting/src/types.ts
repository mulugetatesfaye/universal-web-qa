import {
  derivePriority,
  type EvidenceRef,
  type Finding,
  type FindingRecord,
  type Priority,
  type RunReport,
  type Severity,
} from '@uwqa/schemas';
import type { EvidenceIntegrityStatus, EvidenceVerification } from '@uwqa/evidence';
import type { FindingLifecycleSummary } from '@uwqa/findings';

export interface ReportRenderOptions {
  report: RunReport;
  lifecycle?: FindingLifecycleSummary;
  lifecycleRecords?: readonly FindingRecord[];
  evidenceVerification?: EvidenceVerification;
  generatedAt?: Date;
}

export type EvidenceDisplayStatus = EvidenceIntegrityStatus | 'not-checked';

export function findingPriority(finding: Finding): Priority {
  return finding.priority ?? derivePriority(finding.severity, finding.confidence);
}

export function priorityCounts(findings: readonly Finding[]): Record<Priority, number> {
  const counts: Record<Priority, number> = { P0: 0, P1: 0, P2: 0, P3: 0, P4: 0 };
  for (const finding of findings) counts[findingPriority(finding)] += 1;
  return counts;
}

export function severityCounts(findings: readonly Finding[]): Record<Severity, number> {
  const counts: Record<Severity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    informational: 0,
  };
  for (const finding of findings) counts[finding.severity] += 1;
  return counts;
}

export function evidenceStatus(
  ref: EvidenceRef,
  verification: EvidenceVerification | undefined,
): EvidenceDisplayStatus {
  if (verification === undefined) return 'not-checked';
  const entry = verification.entries.find((candidate) => candidate.id === ref.id);
  return entry?.status ?? 'not-checked';
}

export function evidenceLinkedFindingIds(report: RunReport, evidenceId: string): string[] {
  return report.findings
    .filter((finding) => finding.evidenceIds.includes(evidenceId))
    .map((finding) => finding.id);
}

export function formatBytes(size: number | undefined): string {
  if (size === undefined) return '-';
  if (size < 1_024) return `${size} B`;
  if (size < 1_048_576) return `${(size / 1_024).toFixed(1)} KiB`;
  return `${(size / 1_048_576).toFixed(1)} MiB`;
}

export function generatedAt(options: ReportRenderOptions): string {
  return (options.generatedAt ?? new Date()).toISOString();
}
