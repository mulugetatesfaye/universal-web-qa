import {
  findingRecordSchema,
  findingSchema,
  type Finding,
  type FindingActor,
  type FindingHistoryAction,
  type FindingRecord,
  type FindingStatus,
} from '@uwqa/schemas';
import { ExecutionError, truncateText, UsageError } from '@uwqa/shared';

export const MAX_HISTORY_ENTRIES = 100;
const MAX_NOTE_CHARS = 2_000;

export const FINDING_TRANSITIONS: Readonly<Record<FindingStatus, readonly FindingStatus[]>> = {
  open: ['confirmed', 'false-positive', 'fixed'],
  confirmed: ['false-positive', 'fixed'],
  'false-positive': ['open'],
  fixed: ['verified', 'open'],
  verified: ['open'],
};

export function canTransitionFinding(from: FindingStatus, to: FindingStatus): boolean {
  return FINDING_TRANSITIONS[from].includes(to);
}

export interface FindingTransitionOptions {
  now: Date;
  actor: FindingActor;
  note?: string;
  runId?: string;
}

function verificationForStatus(status: FindingStatus): Finding['verification'] {
  return status === 'verified' ? 'verified' : 'unverified';
}

function parseRecord(record: FindingRecord): FindingRecord {
  const parsed = findingRecordSchema.safeParse(record);
  if (!parsed.success) {
    throw new ExecutionError('Internal error: the updated finding record is invalid', { cause: parsed.error });
  }
  return parsed.data;
}

export function transitionFindingRecord(
  record: FindingRecord,
  to: FindingStatus,
  options: FindingTransitionOptions,
): FindingRecord {
  const from = record.finding.status;
  if (from === to) {
    throw new UsageError(`Finding "${record.finding.id}" is already "${to}"`);
  }
  if (!canTransitionFinding(from, to)) {
    const allowed = FINDING_TRANSITIONS[from].join(', ');
    throw new UsageError(`Cannot transition finding "${record.finding.id}" from "${from}" to "${to}"; allowed: ${allowed}`);
  }

  const nowIso = options.now.toISOString();
  const updatedFinding = findingSchema.parse({
    ...record.finding,
    status: to,
    verification: verificationForStatus(to),
    updatedAt: nowIso,
  });

  const action: FindingHistoryAction = to === 'open' ? 'reopened' : 'status-change';
  const historyEntry = {
    at: nowIso,
    action,
    from,
    to,
    actor: options.actor,
    ...(options.runId === undefined ? {} : { runId: options.runId }),
    ...(options.note === undefined ? {} : { note: truncateText(options.note, MAX_NOTE_CHARS) }),
  };

  return parseRecord({
    ...record,
    finding: updatedFinding,
    history: [...record.history, historyEntry].slice(-MAX_HISTORY_ENTRIES),
  });
}
