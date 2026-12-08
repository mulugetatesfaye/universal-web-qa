import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  findingSchema,
  findingStoreSchema,
  type Finding,
  type FindingHistoryAction,
  type FindingRecord,
  type FindingStatus,
  type FindingStore,
} from '@uwqa/schemas';
import { ExecutionError, NotFoundError, toErrorMessage } from '@uwqa/shared';
import { MAX_HISTORY_ENTRIES, transitionFindingRecord, type FindingTransitionOptions } from './lifecycle.js';

export function findingStorePath(outputRoot: string): string {
  return path.join(outputRoot, 'findings.json');
}

export function emptyFindingStore(now: Date = new Date()): FindingStore {
  return { schemaVersion: 1, updatedAt: now.toISOString(), findings: [] };
}

export async function loadFindingStore(storePath: string, now: Date = new Date()): Promise<FindingStore> {
  let raw: string;
  try {
    raw = await readFile(storePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyFindingStore(now);
    throw new ExecutionError(`Unable to read finding store ${storePath}: ${toErrorMessage(error)}`);
  }

  let json: unknown;
  try {
    json = JSON.parse(raw) as unknown;
  } catch (error) {
    throw new ExecutionError(`Finding store ${storePath} is not valid JSON: ${toErrorMessage(error)}`);
  }

  const parsed = findingStoreSchema.safeParse(json);
  if (!parsed.success) {
    throw new ExecutionError(`Finding store ${storePath} is invalid`, { cause: parsed.error });
  }
  return parsed.data;
}

export async function saveFindingStore(storePath: string, store: FindingStore): Promise<void> {
  const parsed = findingStoreSchema.safeParse(store);
  if (!parsed.success) {
    throw new ExecutionError('Internal error: refusing to write an invalid finding store', { cause: parsed.error });
  }

  const directory = path.dirname(storePath);
  await mkdir(directory, { recursive: true });
  const tempPath = path.join(directory, `.findings-${process.pid}-${randomBytes(4).toString('hex')}.tmp`);
  try {
    await writeFile(tempPath, `${JSON.stringify(parsed.data, null, 2)}\n`, 'utf8');
    await rename(tempPath, storePath);
  } catch (error) {
    await unlink(tempPath).catch(() => undefined);
    throw error;
  }
}

export interface ReconcileFindingsOptions {
  runId: string;
  now: Date;
}

export interface ReconcileFindingsResult {
  store: FindingStore;
  findings: Finding[];
  added: number;
  recurring: number;
  reopened: number;
}

function detectedHistoryEntry(
  at: string,
  to: FindingStatus,
  runId: string,
  from?: FindingStatus,
  reopened = false,
): FindingRecord['history'][number] {
  const action: FindingHistoryAction = reopened ? 'reopened' : 'detected';
  return {
    at,
    action,
    ...(from === undefined ? {} : { from }),
    to,
    actor: 'system',
    runId,
    ...(reopened ? { note: `Detected again in run ${runId}` } : {}),
  };
}

export function reconcileFindingStore(
  store: FindingStore,
  currentFindings: readonly Finding[],
  options: ReconcileFindingsOptions,
): ReconcileFindingsResult {
  const nowIso = options.now.toISOString();
  const records = new Map(store.findings.map((record) => [record.finding.id, record]));
  const updatedFindings: Finding[] = [];
  let added = 0;
  let recurring = 0;
  let reopened = 0;

  for (const finding of currentFindings) {
    const existing = records.get(finding.id);
    if (existing === undefined) {
      const created = findingSchema.parse({
        ...finding,
        status: 'open',
        verification: 'unverified',
        updatedAt: nowIso,
      });
      const record: FindingRecord = {
        finding: created,
        firstSeenAt: nowIso,
        lastSeenAt: nowIso,
        lastRunId: options.runId,
        occurrences: 1,
        history: [detectedHistoryEntry(nowIso, 'open', options.runId)],
      };
      records.set(finding.id, record);
      updatedFindings.push(created);
      added += 1;
      continue;
    }

    recurring += 1;
    const wasResolved = existing.finding.status === 'fixed' || existing.finding.status === 'verified';
    const nextStatus: FindingStatus = wasResolved ? 'open' : existing.finding.status;
    if (wasResolved) reopened += 1;

    const updated = findingSchema.parse({
      ...finding,
      status: nextStatus,
      verification: wasResolved ? 'unverified' : existing.finding.verification,
      createdAt: existing.finding.createdAt,
      updatedAt: nowIso,
    });

    const record: FindingRecord = {
      ...existing,
      finding: updated,
      lastSeenAt: nowIso,
      lastRunId: options.runId,
      occurrences: Math.min(1_000_000_000, existing.occurrences + 1),
      history: [
        ...existing.history,
        detectedHistoryEntry(nowIso, nextStatus, options.runId, existing.finding.status, wasResolved),
      ].slice(-MAX_HISTORY_ENTRIES),
    };
    records.set(finding.id, record);
    updatedFindings.push(updated);
  }

  const nextStore = findingStoreSchema.parse({
    schemaVersion: 1,
    updatedAt: nowIso,
    findings: [...records.values()].sort(
      (left, right) =>
        left.firstSeenAt.localeCompare(right.firstSeenAt) || left.finding.id.localeCompare(right.finding.id),
    ),
  });

  return { store: nextStore, findings: updatedFindings, added, recurring, reopened };
}

export interface UpdateFindingStatusOptions {
  now: Date;
  note?: string;
  runId?: string;
}

export function updateFindingRecordStatus(
  store: FindingStore,
  findingId: string,
  to: FindingStatus,
  options: UpdateFindingStatusOptions,
): FindingStore {
  const index = store.findings.findIndex((record) => record.finding.id === findingId);
  if (index === -1) {
    throw new NotFoundError(`Finding "${findingId}" was not found in the finding store`);
  }

  const record = store.findings[index];
  if (record === undefined) {
    throw new NotFoundError(`Finding "${findingId}" was not found in the finding store`);
  }

  const transitionOptions: FindingTransitionOptions = {
    now: options.now,
    actor: 'user',
    ...(options.note === undefined ? {} : { note: options.note }),
    ...(options.runId === undefined ? {} : { runId: options.runId }),
  };
  const updated = transitionFindingRecord(record, to, transitionOptions);
  const findings = [...store.findings];
  findings[index] = updated;

  return findingStoreSchema.parse({
    ...store,
    updatedAt: options.now.toISOString(),
    findings,
  });
}

export interface FindingLifecycleSummary {
  total: number;
  byStatus: Record<FindingStatus, number>;
  active: number;
  fixedPendingVerification: number;
  verified: number;
  falsePositive: number;
  lastSeenAt?: string;
}

export function summarizeFindingStore(store: FindingStore): FindingLifecycleSummary {
  const byStatus: Record<FindingStatus, number> = {
    open: 0,
    confirmed: 0,
    'false-positive': 0,
    fixed: 0,
    verified: 0,
  };
  let lastSeenAt: string | undefined;

  for (const record of store.findings) {
    byStatus[record.finding.status] += 1;
    if (lastSeenAt === undefined || record.lastSeenAt > lastSeenAt) {
      lastSeenAt = record.lastSeenAt;
    }
  }

  return {
    total: store.findings.length,
    byStatus,
    active: byStatus.open + byStatus.confirmed,
    fixedPendingVerification: byStatus.fixed,
    verified: byStatus.verified,
    falsePositive: byStatus['false-positive'],
    ...(lastSeenAt === undefined ? {} : { lastSeenAt }),
  };
}
