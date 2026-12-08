import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
});
