import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { evidenceIndexSchema, evidenceRefSchema, type EvidenceRef } from '@uwqa/schemas';
import { EvidenceStore, verifyEvidence } from '@uwqa/evidence';

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'uwqa-evidence-'));
  tempDirs.push(dir);
  return dir;
}

const FIXED_NOW = () => new Date('2026-01-01T00:00:00.000Z');

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function storeFor(root: string): EvidenceStore {
  return new EvidenceStore({ projectRoot: root, evidenceDir: path.join(root, 'reports', 'runs', 'run_1', 'evidence') });
}

describe('EvidenceStore', () => {
  it('writes content-addressed artifacts deterministically and deduplicates identical content', async () => {
    const dir = await tempDir();
    const store = storeFor(dir);
    const first = await store.write({
      contents: '{"ok":true}',
      kind: 'audit-json',
      extension: 'json',
      description: 'Audit results',
      now: FIXED_NOW,
    });
    const second = await store.write({
      contents: '{"ok":true}',
      kind: 'audit-json',
      extension: 'json',
      description: 'Duplicate audit results',
      now: FIXED_NOW,
    });
    const otherKind = await store.write({
      contents: '{"ok":true}',
      kind: 'json',
      extension: 'json',
      description: 'Same bytes, different kind',
      now: FIXED_NOW,
    });

    const digest = createHash('sha256').update('{"ok":true}').digest('hex');
    expect(first.path.endsWith(`${digest}.json`)).toBe(true);
    expect(first.sha256).toBe(digest);
    expect(first.sizeBytes).toBe(Buffer.byteLength('{"ok":true}'));
    expect(first.createdAt).toBe(FIXED_NOW().toISOString());
    expect(first.path).not.toContain('\\');
    expect(second.id).toBe(first.id);
    expect(otherKind.id).not.toBe(first.id);
    expect((await readFile(path.join(dir, first.path), 'utf8'))).toBe('{"ok":true}');
  });

  it('writes a validated evidence index', async () => {
    const dir = await tempDir();
    const store = storeFor(dir);
    const ref = await store.write({
      contents: new Uint8Array([137, 80, 78, 71]),
      kind: 'screenshot',
      extension: 'png',
      description: 'Screenshot',
      now: FIXED_NOW,
    });
    const written = await store.writeIndex({ runId: 'run_1', entries: [ref], now: FIXED_NOW });
    expect(written.indexPath.endsWith(path.join('evidence', 'index.json'))).toBe(true);

    const onDisk = JSON.parse(await readFile(written.indexPath, 'utf8')) as unknown;
    expect(evidenceIndexSchema.safeParse(onDisk).success).toBe(true);
    expect(written.index.entries[0]?.id).toBe(ref.id);
  });

  it('rejects invalid extensions and evidence directories outside the project', async () => {
    const dir = await tempDir();
    const store = storeFor(dir);
    await expect(
      store.write({ contents: 'x', kind: 'text', extension: '../x', description: 'x', now: FIXED_NOW }),
    ).rejects.toMatchObject({ code: 'USAGE' });

    expect(
      () => new EvidenceStore({ projectRoot: dir, evidenceDir: path.join(dir, '..', 'outside') }),
    ).toThrow(/escapes project root/);
  });
});

describe('verifyEvidence', () => {
  it('verifies hashes and sizes, and reports tampering, missing files, and unsafe paths', async () => {
    const dir = await tempDir();
    const store = storeFor(dir);
    const ref = await store.write({
      contents: 'evidence',
      kind: 'text',
      extension: 'txt',
      description: 'Text evidence',
      now: FIXED_NOW,
    });
    const noHash = evidenceRefSchema.parse({
      id: 'evd_no_hash',
      kind: 'text',
      path: ref.path,
      description: 'No hash',
      createdAt: FIXED_NOW().toISOString(),
    });
    const unsafe = evidenceRefSchema.parse({
      id: 'evd_unsafe',
      kind: 'text',
      path: '../outside.txt',
      sha256: ref.sha256,
      createdAt: FIXED_NOW().toISOString(),
    });
    const missing = evidenceRefSchema.parse({
      ...ref,
      id: 'evd_missing',
      path: 'reports/runs/run_1/evidence/missing.txt',
    });

    const initial = await verifyEvidence(dir, [ref, noHash, unsafe, missing]);
    expect(initial.checked).toBe(4);
    expect(initial.verified).toBe(1);
    expect(initial.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: ref.id, status: 'verified' }),
        expect.objectContaining({ id: 'evd_no_hash', status: 'no-hash' }),
        expect.objectContaining({ id: 'evd_unsafe', status: 'unsafe-path' }),
        expect.objectContaining({ id: 'evd_missing', status: 'missing' }),
      ]),
    );

    await writeFile(path.join(dir, ref.path), 'tampered', 'utf8');
    const tampered = await verifyEvidence(dir, [ref]);
    expect(tampered.entries[0]?.status).toBe('hash-mismatch');

    await unlink(path.join(dir, ref.path));
    const deleted = await verifyEvidence(dir, [ref]);
    expect(deleted.entries[0]?.status).toBe('missing');
    expect(deleted.verified).toBe(0);
  });

  it('detects size mismatches after a matching hash', async () => {
    const dir = await tempDir();
    const store = storeFor(dir);
    const ref = await store.write({
      contents: 'evidence',
      kind: 'text',
      extension: 'txt',
      description: 'Text evidence',
      now: FIXED_NOW,
    });
    const wrongSize = evidenceRefSchema.parse({ ...ref, sizeBytes: (ref.sizeBytes ?? 0) + 1 }) as EvidenceRef;
    const result = await verifyEvidence(dir, [wrongSize]);
    expect(result.entries[0]?.status).toBe('size-mismatch');
  });
});
