import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { VisualCapture } from '@uwqa/schemas';
import {
  comparePngs,
  decodePng,
  loadVisualBaseline,
  loadVisualBaselineManifest,
  mapVisualMismatchToFinding,
  sha256Bytes,
  visualBaselineDirectory,
  visualBaselineKey,
  writeVisualBaselines,
} from '@uwqa/visual';
import { solidPng } from '../../../tests/helpers/png.js';

const tempDirs: string[] = [];
const VIEWPORT = { label: 'desktop-1280', width: 1280, height: 800 };
const FIXED_NOW = () => new Date('2026-01-01T00:00:00.000Z');

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'uwqa-visual-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function capture(overrides: Partial<VisualCapture> = {}): VisualCapture {
  return {
    key: 'a'.repeat(64),
    url: 'http://site.test/',
    viewport: VIEWPORT,
    browser: 'chromium',
    status: 'mismatch',
    evidenceId: 'evd_1',
    diffPixels: 4,
    diffRatio: 0.25,
    ...overrides,
  };
}

describe('PNG decoding and comparison', () => {
  it('decodes RGBA and RGB images', () => {
    const rgba = decodePng(solidPng(2, 1, [255, 0, 0, 128]));
    expect(rgba.width).toBe(2);
    expect(rgba.height).toBe(1);
    expect([...rgba.rgba]).toEqual([255, 0, 0, 128, 255, 0, 0, 128]);

    const rgb = decodePng(solidPng(1, 1, [10, 20, 30], 3));
    expect([...rgb.rgba]).toEqual([10, 20, 30, 255]);
  });

  it('matches identical images and reports pixel differences', () => {
    const red = solidPng(2, 2, [255, 0, 0, 255]);
    expect(comparePngs(red, red, { threshold: 0 })).toEqual({ status: 'match', diffPixels: 0, diffRatio: 0 });

    const blue = solidPng(2, 2, [0, 0, 255, 255]);
    const mismatch = comparePngs(blue, red, { threshold: 0.01 });
    expect(mismatch).toEqual({ status: 'mismatch', diffPixels: 4, diffRatio: 1 });
  });

  it('tolerates small per-channel differences and mismatched sizes', () => {
    const near = comparePngs(solidPng(1, 1, [250, 0, 0, 255]), solidPng(1, 1, [255, 0, 0, 255]), {
      threshold: 0,
      pixelTolerance: 16,
    });
    expect(near.status).toBe('match');

    const sizes = comparePngs(solidPng(2, 1, [0, 0, 0, 255]), solidPng(1, 1, [0, 0, 0, 255]), {
      threshold: 0,
    });
    expect(sizes).toEqual({ status: 'size-mismatch', diffPixels: 2, diffRatio: 1 });
  });

  it('rejects unsupported or malformed PNG input', () => {
    expect(() => decodePng(new Uint8Array([137, 80, 78, 71]))).toThrow(/short/);
    expect(() => decodePng(new Uint8Array(40))).toThrow(/Not a PNG/);
  });
});

describe('visual baselines', () => {
  it('writes an atomic manifest and reads the baseline back', async () => {
    const root = await tempDir();
    const contents = solidPng(2, 2, [1, 2, 3, 255]);
    const written = await writeVisualBaselines({
      projectRoot: root,
      baselineDir: '.uwqa/visual-baselines',
      inputs: [{ url: 'http://site.test/', viewport: VIEWPORT, browser: 'chromium', contents }],
      now: FIXED_NOW,
    });

    expect(written.entries).toHaveLength(1);
    expect(written.entries[0]).toMatchObject({
      url: 'http://site.test/',
      viewport: VIEWPORT,
      browser: 'chromium',
      sha256: sha256Bytes(contents),
      sizeBytes: contents.byteLength,
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    const manifest = JSON.parse(
      await readFile(path.join(root, '.uwqa', 'visual-baselines', 'manifest.json'), 'utf8'),
    ) as { schemaVersion: number; entries: unknown[] };
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.entries).toHaveLength(1);

    const loaded = await loadVisualBaseline(root, '.uwqa/visual-baselines', {
      url: 'http://site.test/',
      viewport: VIEWPORT,
      browser: 'chromium',
    });
    expect(loaded?.entry.sha256).toBe(sha256Bytes(contents));
    expect(Buffer.from(loaded?.contents ?? []).equals(Buffer.from(contents))).toBe(true);
  });

  it('returns an empty manifest when none exists and undefined for unknown captures', async () => {
    const root = await tempDir();
    const manifest = await loadVisualBaselineManifest(root, '.uwqa/visual-baselines', FIXED_NOW());
    expect(manifest.entries).toEqual([]);

    const loaded = await loadVisualBaseline(root, '.uwqa/visual-baselines', {
      url: 'http://site.test/none',
      viewport: VIEWPORT,
      browser: 'chromium',
    });
    expect(loaded).toBeUndefined();
  });

  it('detects tampered baseline images', async () => {
    const root = await tempDir();
    const written = await writeVisualBaselines({
      projectRoot: root,
      baselineDir: 'baselines',
      inputs: [
        { url: 'http://site.test/', viewport: VIEWPORT, browser: 'chromium', contents: solidPng(1, 1, [0, 0, 0, 255]) },
      ],
    });
    const entry = written.entries[0]!;
    await writeFile(path.join(written.directory, 'images', `${entry.key}.png`), solidPng(1, 1, [255, 255, 255, 255]));

    await expect(
      loadVisualBaseline(root, 'baselines', { url: 'http://site.test/', viewport: VIEWPORT, browser: 'chromium' }),
    ).rejects.toThrow(/does not match its manifest hash/);
  });

  it('refuses baseline directories outside the project and empty approvals', async () => {
    const root = await tempDir();
    expect(() => visualBaselineDirectory(root, '../escape')).toThrow();
    await expect(
      writeVisualBaselines({ projectRoot: root, baselineDir: 'baselines', inputs: [] }),
    ).rejects.toThrow(/No visual baseline captures/);
  });

  it('keys captures by browser, viewport, and URL', () => {
    const base = { url: 'http://site.test/', viewport: VIEWPORT, browser: 'chromium' };
    expect(visualBaselineKey(base)).toBe(visualBaselineKey({ ...base }));
    expect(visualBaselineKey(base)).not.toBe(visualBaselineKey({ ...base, browser: 'firefox' }));
    expect(visualBaselineKey(base)).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe('visual regression findings', () => {
  it('creates a finding that points to explicit approval', () => {
    const finding = mapVisualMismatchToFinding(capture(), { runId: 'run_1', now: FIXED_NOW });
    expect(finding).toMatchObject({
      id: `fnd_vis_${'a'.repeat(16)}`,
      category: 'visual',
      severity: 'high',
      status: 'open',
      url: 'http://site.test/',
      evidenceIds: ['evd_1'],
      tool: { id: 'uwqa-visual' },
    });
    expect(finding?.recommendation).toContain('uwqa visual approve --from run_1 --confirm');
    expect(finding?.recommendation).toContain('Never update baselines automatically');
  });

  it('ignores matched captures', () => {
    expect(mapVisualMismatchToFinding(capture({ status: 'match', diffPixels: 0, diffRatio: 0 }), { runId: 'run_1' })).toBeUndefined();
    expect(mapVisualMismatchToFinding(capture({ status: 'new' }), { runId: 'run_1' })).toBeUndefined();
  });
});
