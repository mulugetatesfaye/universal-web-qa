import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { inspectProject } from '@uwqa/project-detector';

const tempDirs: string[] = [];

function fixture(name: string): string {
  return fileURLToPath(new URL(`../../../fixtures/projects/${name}`, import.meta.url));
}

const fixedNow = (): Date => new Date('2026-01-01T00:00:00.000Z');

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('inspectProject — Next.js fixture', () => {
  it('identifies the framework, routes, env names and tooling references', async () => {
    const profile = await inspectProject({ root: fixture('nextjs-app'), now: fixedNow });

    expect(profile.framework.id).toBe('nextjs');
    expect(profile.framework.confidence).toBe('confirmed');
    expect(profile.framework.evidence).toContain('package dependency: next');
    expect(profile.packageManager).toBe('pnpm');
    expect(profile.runtime).toBe('node >=22');
    expect(profile.languages).toContain('typescript');
    expect(profile.scripts.dev).toBe('next dev');
    expect(profile.generatedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(profile.routeInventoryComplete).toBe(false);

    const routes = profile.routeHints.map((hint) => hint.path);
    expect(routes).toEqual(
      expect.arrayContaining(['/', '/about', '/pricing', '/blog/:slug', '/api/health', '/legacy', '/api/legacy']),
    );
    const health = profile.routeHints.find((hint) => hint.path === '/api/health');
    expect(health?.kind).toBe('api');

    expect(profile.envVarNames).toEqual(
      expect.arrayContaining(['DATABASE_URL', 'NEXT_PUBLIC_API_URL', 'STRIPE_SECRET_KEY']),
    );
    expect(profile.apiSpecs).toContain('openapi.json');
    expect(profile.ciWorkflows).toContain('.github/workflows/ci.yml');
    expect(profile.testFrameworks).toContain('vitest');
    expect(profile.testPaths).toContain('tests');
    expect(profile.authReferences).toContain('src/auth/session.ts');
    expect(profile.dataReferences).toContain('prisma/schema.prisma');
    expect(profile.sourceDirs).toEqual(expect.arrayContaining(['app', 'pages', 'src']));
    expect(profile.warnings.length).toBeGreaterThan(0);
  });

  it('never copies secret values from example env files', async () => {
    const profile = await inspectProject({ root: fixture('nextjs-app'), now: fixedNow });
    const serialized = JSON.stringify(profile);
    expect(serialized).not.toContain('fixture_secret_value');
    expect(serialized).not.toContain('sk_test_fixture_value');
  });
});

describe('inspectProject — static and unknown fixtures', () => {
  it('detects a static HTML site and its pages', async () => {
    const profile = await inspectProject({ root: fixture('static-site'), now: fixedNow });
    expect(profile.framework.id).toBe('static-html');
    expect(profile.framework.confidence).toBe('medium');
    expect(profile.routeHints.map((hint) => hint.path)).toEqual(['/', '/about', '/contact']);
    expect(profile.envVarNames).toEqual(['ANALYTICS_ID']);
  });

  it('falls back gracefully for unknown projects', async () => {
    const profile = await inspectProject({ root: fixture('unknown-site'), now: fixedNow });
    expect(profile.framework.id).toBe('unknown');
    expect(profile.framework.confidence).toBe('low');
    expect(profile.routeHints).toEqual([]);
    expect(profile.warnings.some((warning) => warning.includes('generic fallback'))).toBe(true);
  });

  it('survives a malformed package.json and reports a warning', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'uwqa-detector-'));
    tempDirs.push(dir);
    await writeFile(path.join(dir, 'package.json'), '{not json', 'utf8');
    await writeFile(path.join(dir, 'index.html'), '<!doctype html><title>x</title>', 'utf8');

    const profile = await inspectProject({ root: dir, now: fixedNow });
    expect(profile.framework.id).toBe('static-html');
    expect(profile.warnings.some((warning) => warning.includes('could not be parsed'))).toBe(true);
  });

  it('fails clearly when the project directory does not exist', async () => {
    await expect(inspectProject({ root: path.join(os.tmpdir(), 'uwqa-does-not-exist-xyz') })).rejects.toThrow(
      /not found/,
    );
  });
});
