import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runCli } from '../../apps/cli/src/cli.js';
import { createStringIo } from '../../apps/cli/src/io.js';

const enabled = process.env.UWQA_BROWSER_TESTS === '1';

const HOME_HTML = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>Home</title></head>
  <body>
    <main>
      <h1>Accessibility fixture</h1>
      <a href="/about">About</a>
      <img class="hero" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
    </main>
  </body>
</html>`;

const ABOUT_HTML = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>About</title></head>
  <body><main><h1>About</h1><button class="icon"></button></main></body>
</html>`;

describe.skipIf(!enabled)('real browser accessibility scan', () => {
  let server: Server;
  let baseUrl: string;
  let projectDir: string;
  const tempDirs: string[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const headers = {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': "default-src 'self'",
      };
      if (url.pathname === '/') {
        response.writeHead(200, headers);
        response.end(HOME_HTML);
        return;
      }
      if (url.pathname === '/about') {
        response.writeHead(200, headers);
        response.end(ABOUT_HTML);
        return;
      }
      response.writeHead(404, headers);
      response.end('<!doctype html><html lang="en"><body><h1>Not found</h1></body></html>');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}/`;

    projectDir = await mkdtemp(path.join(os.tmpdir(), 'uwqa-browser-'));
    tempDirs.push(projectDir);
    await writeFile(
      path.join(projectDir, 'uwqa.config.json'),
      JSON.stringify({
        version: 1,
        project: { root: '.', baseUrl },
        modules: ['accessibility'],
        crawl: { maxPages: 2, maxDepth: 1, pageTimeoutMs: 15_000 },
        reporting: { outputDir: 'reports' },
      }),
      'utf8',
    );
  }, 30_000);

  afterAll(async () => {
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it(
    'crawls the site, runs axe-core, and writes findings with evidence',
    async () => {
      const io = createStringIo();
      const code = await runCli(['scan', '--format', 'json'], { io, cwd: projectDir, env: {} });
      expect(code, io.stderr).toBe(0);

      const report = JSON.parse(io.stdout) as {
        status: string;
        summary: { pages: number; audited: number; findings: number };
        findings: Array<{ category: string; tool?: { id: string }; evidenceIds: string[] }>;
        evidence: Array<{ id: string; kind: string; path: string }>;
      };

      expect(report.status).toBe('completed');
      expect(report.summary.pages).toBe(2);
      expect(report.summary.audited).toBe(2);
      expect(report.summary.findings).toBeGreaterThan(0);
      expect(report.findings.every((finding) => finding.category === 'accessibility')).toBe(true);
      expect(report.findings.every((finding) => finding.tool?.id === 'axe-core')).toBe(true);
      expect(report.findings.every((finding) => finding.evidenceIds.length > 0)).toBe(true);
      expect(report.evidence.some((item) => item.kind === 'screenshot')).toBe(true);

      const auditEvidence = report.evidence.find((item) => item.kind === 'audit-json');
      expect(auditEvidence).toBeDefined();
      const evidencePath = path.join(projectDir, auditEvidence?.path ?? 'missing');
      const audit = await readFile(evidencePath, 'utf8');
      expect(audit.length).toBeGreaterThan(0);
    },
    120_000,
  );

  it(
    'runs the full workflow with lifecycle state and rendered reports',
    async () => {
      const io = createStringIo();
      const code = await runCli(
        ['run', '--format', 'json', '--report-formats', 'json,markdown,html'],
        { io, cwd: projectDir, env: {} },
      );
      expect(code, io.stderr).toBe(0);

      const envelope = JSON.parse(io.stdout) as {
        report: { runId: string; status: string; findings: Array<{ status: string }> };
        lifecycle: { total: number; byStatus: Record<string, number> };
        findingStore: string;
        artifacts: Array<{ format: string; path: string }>;
      };

      expect(envelope.report.status).toBe('completed');
      expect(envelope.report.findings.length).toBeGreaterThan(0);
      expect(envelope.report.findings.every((finding) => finding.status === 'open')).toBe(true);
      expect(envelope.lifecycle.total).toBeGreaterThan(0);
      expect(envelope.lifecycle.byStatus.open).toBeGreaterThan(0);

      expect(envelope.artifacts.map((artifact) => artifact.format)).toEqual(
        expect.arrayContaining(['json', 'markdown', 'html']),
      );
      for (const artifact of envelope.artifacts) {
        await expect(access(path.join(projectDir, artifact.path))).resolves.toBeUndefined();
      }

      const jsonArtifact = envelope.artifacts.find((artifact) => artifact.format === 'json');
      const runDir = path.dirname(path.join(projectDir, jsonArtifact?.path ?? 'missing'));
      await expect(access(path.join(runDir, 'evidence', 'index.json'))).resolves.toBeUndefined();

      const markdown = await readFile(path.join(runDir, 'report.md'), 'utf8');
      expect(markdown).toContain('Persistent finding lifecycle');
      expect(markdown).toContain('## Evidence');

      const html = await readFile(path.join(runDir, 'report.html'), 'utf8');
      expect(html).toContain("default-src 'none'");
      expect(html).not.toMatch(/<script/i);

      const store = JSON.parse(
        await readFile(path.join(projectDir, envelope.findingStore), 'utf8'),
      ) as { findings: Array<{ firstSeenAt: string; lastSeenAt: string; occurrences: number }> };
      expect(store.findings.length).toBeGreaterThan(0);
      expect(store.findings.every((record) => record.occurrences === 1)).toBe(true);

      const listIo = createStringIo();
      const listCode = await runCli(['findings', 'list', '--format', 'json'], {
        io: listIo,
        cwd: projectDir,
        env: {},
      });
      expect(listCode, listIo.stderr).toBe(0);
      const listed = JSON.parse(listIo.stdout) as { findings: unknown[] };
      expect(listed.findings.length).toBe(store.findings.length);
    },
    120_000,
  );
});
