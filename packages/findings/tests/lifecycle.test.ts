import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Finding, FindingStore } from '@uwqa/schemas';
import {
  emptyFindingStore,
  findingStorePath,
  loadFindingStore,
  reconcileFindingStore,
  saveFindingStore,
  summarizeFindingStore,
  updateFindingRecordStatus,
} from '@uwqa/findings';

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'uwqa-findings-'));
  tempDirs.push(dir);
  return dir;
}

const FINDING: Finding = {
  id: 'fnd_axe_0123456789abcdef',
  category: 'accessibility',
  title: 'Images must have alternate text',
  description: 'The image has no alternate text.',
  severity: 'critical',
  priority: 'P0',
  confidence: 'high',
  status: 'open',
  url: 'http://site.test/',
  files: [],
  recommendation: 'Add an alt attribute.',
  evidenceIds: ['evd_1'],
  tool: { id: 'axe-core', version: '4.14.1' },
  reproSteps: ['Open http://site.test/.', 'Run axe-core rule "image-alt".'],
  remediation: { available: false },
  verification: 'unverified',
  createdAt: '2026-01-01T00:00:00.000Z',
};

function at(second: number): Date {
  return new Date(Date.UTC(2026, 0, 1, 0, 0, second));
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('finding reconciliation', () => {
  it('creates open records with history and accumulates repeat detections', () => {
    const store = emptyFindingStore(at(0));
    const first = reconcileFindingStore(store, [FINDING], { runId: 'run_1', now: at(1) });
    expect(first.added).toBe(1);
    expect(first.recurring).toBe(0);
    expect(first.reopened).toBe(0);
    expect(first.findings[0]?.status).toBe('open');
    expect(first.store.findings).toHaveLength(1);
    expect(first.store.findings[0]).toMatchObject({
      occurrences: 1,
      firstSeenAt: at(1).toISOString(),
      lastSeenAt: at(1).toISOString(),
      lastRunId: 'run_1',
    });
    expect(first.store.findings[0]?.history[0]).toMatchObject({ action: 'detected', to: 'open', actor: 'system' });

    const second = reconcileFindingStore(first.store, [FINDING], { runId: 'run_2', now: at(2) });
    expect(second.added).toBe(0);
    expect(second.recurring).toBe(1);
    expect(second.findings[0]?.status).toBe('open');
    expect(second.store.findings[0]).toMatchObject({
      occurrences: 2,
      firstSeenAt: at(1).toISOString(),
      lastSeenAt: at(2).toISOString(),
      lastRunId: 'run_2',
    });
    expect(second.store.findings[0]?.history).toHaveLength(2);
  });

  it('preserves confirmed and false-positive statuses but reopens fixed or verified findings', () => {
    let store = reconcileFindingStore(emptyFindingStore(at(0)), [FINDING], { runId: 'run_1', now: at(1) }).store;
    store = updateFindingRecordStatus(store, FINDING.id, 'confirmed', { now: at(2), note: 'Reproduced' });
    store = updateFindingRecordStatus(store, FINDING.id, 'false-positive', {
      now: at(3),
      note: 'Decorative image',
    });

    const falsePositive = reconcileFindingStore(store, [FINDING], { runId: 'run_2', now: at(4) });
    expect(falsePositive.reopened).toBe(0);
    expect(falsePositive.findings[0]?.status).toBe('false-positive');
    expect(falsePositive.store.findings[0]?.occurrences).toBe(2);

    store = updateFindingRecordStatus(store, FINDING.id, 'open', { now: at(5) });
    store = updateFindingRecordStatus(store, FINDING.id, 'confirmed', { now: at(6) });
    store = updateFindingRecordStatus(store, FINDING.id, 'fixed', { now: at(7), note: 'Added alt text' });
    store = updateFindingRecordStatus(store, FINDING.id, 'verified', { now: at(8), note: 'Manual re-check' });
    expect(store.findings[0]?.finding.verification).toBe('verified');

    const regression = reconcileFindingStore(store, [FINDING], { runId: 'run_3', now: at(9) });
    expect(regression.reopened).toBe(1);
    expect(regression.findings[0]?.status).toBe('open');
    expect(regression.findings[0]?.verification).toBe('unverified');
    const record = regression.store.findings[0];
    expect(record?.history.at(-1)).toMatchObject({
      action: 'reopened',
      from: 'verified',
      to: 'open',
      actor: 'system',
      runId: 'run_3',
    });
  });

  it('rejects invalid and no-op status transitions', () => {
    let store = reconcileFindingStore(emptyFindingStore(at(0)), [FINDING], { runId: 'run_1', now: at(1) }).store;
    expect(() => updateFindingRecordStatus(store, FINDING.id, 'verified', { now: at(2) })).toThrow(
      /Cannot transition/,
    );
    expect(() => updateFindingRecordStatus(store, FINDING.id, 'open', { now: at(2) })).toThrow(/already/);
    expect(() => updateFindingRecordStatus(store, 'fnd_missing', 'confirmed', { now: at(2) })).toThrow(
      /was not found/,
    );

    store = updateFindingRecordStatus(store, FINDING.id, 'confirmed', {
      now: at(3),
      note: 'Confirmed by reviewer',
    });
    expect(store.findings[0]?.history.at(-1)).toMatchObject({
      action: 'status-change',
      from: 'open',
      to: 'confirmed',
      actor: 'user',
      note: 'Confirmed by reviewer',
    });
  });
});

describe('finding store persistence', () => {
  it('round-trips a validated store atomically', async () => {
    const dir = await tempDir();
    const storePath = findingStorePath(dir);
    const reconciled = reconcileFindingStore(emptyFindingStore(at(0)), [FINDING], {
      runId: 'run_1',
      now: at(1),
    });
    await saveFindingStore(storePath, reconciled.store);
    expect(storePath).toBe(path.join(dir, 'findings.json'));

    const loaded = await loadFindingStore(storePath);
    expect(loaded).toEqual(reconciled.store);
    expect((await readdir(dir)).filter((name) => name.endsWith('.tmp'))).toEqual([]);

    const parsed = JSON.parse(await readFile(storePath, 'utf8')) as { schemaVersion: number };
    expect(parsed.schemaVersion).toBe(1);
  });

  it('returns an empty store when missing and reports corrupt stores', async () => {
    const dir = await tempDir();
    const missing = await loadFindingStore(path.join(dir, 'findings.json'), at(5));
    expect(missing.findings).toEqual([]);
    expect(missing.updatedAt).toBe(at(5).toISOString());

    const corruptPath = path.join(dir, 'corrupt.json');
    await writeFile(corruptPath, '{not json', 'utf8');
    await expect(loadFindingStore(corruptPath)).rejects.toMatchObject({ code: 'EXECUTION' });

    const invalidPath = path.join(dir, 'invalid.json');
    await writeFile(invalidPath, JSON.stringify({ schemaVersion: 1, updatedAt: at(1).toISOString(), findings: [{}] }), 'utf8');
    await expect(loadFindingStore(invalidPath)).rejects.toMatchObject({ code: 'EXECUTION' });
  });

  it('summarizes lifecycle counts', () => {
    let store: FindingStore = reconcileFindingStore(emptyFindingStore(at(0)), [FINDING], {
      runId: 'run_1',
      now: at(1),
    }).store;
    store = updateFindingRecordStatus(store, FINDING.id, 'confirmed', { now: at(2) });
    const summary = summarizeFindingStore(store);
    expect(summary).toMatchObject({
      total: 1,
      active: 1,
      fixedPendingVerification: 0,
      verified: 0,
      falsePositive: 0,
      byStatus: { open: 0, confirmed: 1, 'false-positive': 0, fixed: 0, verified: 0 },
    });
  });
});
