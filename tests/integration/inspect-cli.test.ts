import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProjectProfile } from '@uwqa/schemas';
import { runCli } from '../../apps/cli/src/cli.js';
import { createStringIo } from '../../apps/cli/src/io.js';

const tempDirs: string[] = [];
const nextjsFixture = fileURLToPath(new URL('../../fixtures/projects/nextjs-app', import.meta.url));

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'uwqa-integration-'));
  tempDirs.push(dir);
  return dir;
}

async function run(args: readonly string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const io = createStringIo();
  const code = await runCli(args, { io, cwd: nextjsFixture, env: {} });
  return { code, stdout: io.stdout, stderr: io.stderr };
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('uwqa inspect (end-to-end on the Next.js fixture)', () => {
  it('emits a schema-shaped project profile without leaking secrets', async () => {
    const result = await run(['inspect', '--format', 'json']);
    expect(result.code).toBe(0);

    const profile = JSON.parse(result.stdout) as ProjectProfile;
    expect(profile.schemaVersion).toBe(1);
    expect(profile.framework.id).toBe('nextjs');
    expect(profile.routeHints.some((hint) => hint.path === '/about')).toBe(true);
    expect(profile.envVarNames).toContain('DATABASE_URL');

    expect(result.stdout).not.toContain('fixture_secret_value');
    expect(result.stdout).not.toContain('sk_test_fixture_value');
  });

  it('produces a human-readable summary by default', async () => {
    const result = await run(['inspect']);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('Framework: nextjs');
    expect(result.stdout).toContain('Route hints');
    expect(result.stdout).toContain('Warnings:');
  });

  it('writes the profile to --output', async () => {
    const dir = await tempDir();
    const target = path.join(dir, 'profile.json');
    const result = await run(['inspect', '--format', 'json', '--output', target]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('Wrote json project profile');

    const profile = JSON.parse(await readFile(target, 'utf8')) as ProjectProfile;
    expect(profile.framework.id).toBe('nextjs');
  });
});
