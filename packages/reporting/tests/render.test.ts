import { describe, expect, it } from 'vitest';
import {
  runReportSchema,
  type FindingRecord,
  type RunReport,
} from '@uwqa/schemas';
import type { FindingLifecycleSummary } from '@uwqa/findings';
import type { EvidenceVerification } from '@uwqa/evidence';
import { renderHtmlReport, renderJsonReport, renderMarkdownReport } from '@uwqa/reporting';

const HOSTILE = '<script>alert("x")</script>';
const HOSTILE_TITLE = `Images ${HOSTILE} need alt text`;
const EVIDENCE_SHA = 'a'.repeat(64);

function buildReport(): RunReport {
  return runReportSchema.parse({
    schemaVersion: 1,
    runId: 'run_1',
    status: 'completed',
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: '2026-01-01T00:00:01.000Z',
    baseUrl: 'http://site.test/',
    viewport: { label: 'desktop', width: 1280, height: 800 },
    browser: { name: 'chromium', version: '159.0.0' },
    axeCoreVersion: '4.14.1',
    crawl: { maxPages: 5, maxDepth: 1, pagesVisited: 1, pagesFailed: 0, limitReached: false },
    summary: {
      pages: 1,
      pagesFailed: 0,
      audited: 1,
      findings: 1,
      bySeverity: { critical: 1, high: 0, medium: 0, low: 0, informational: 0 },
      byPriority: { P0: 1, P1: 0, P2: 0, P3: 0, P4: 0 },
    },
    pages: [
      {
        url: 'http://site.test/',
        depth: 0,
        httpStatus: 200,
        title: HOSTILE,
        loadTimeMs: 12,
        linksDiscovered: 0,
        accessibility: { audited: true, violations: 1, incomplete: 0 },
      },
    ],
    findings: [
      {
        id: 'fnd_axe_0123456789abcdef',
        category: 'accessibility',
        title: HOSTILE_TITLE,
        description: `A | table cell and ${HOSTILE} with [a link](javascript:alert(1)).`,
        severity: 'critical',
        priority: 'P0',
        confidence: 'high',
        status: 'open',
        url: 'http://site.test/',
        files: [],
        recommendation: `Add alt text ${HOSTILE}.`,
        evidenceIds: ['evd_1'],
        tool: { id: 'axe-core', version: '4.14.1' },
        reproSteps: [`Open http://site.test/ ${HOSTILE}`, 'Run axe-core.'],
        remediation: { available: false },
        verification: 'unverified',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    evidence: [
      {
        id: 'evd_1',
        kind: 'screenshot',
        path: 'reports/runs/run_1/evidence/screenshot.png',
        description: `Screenshot ${HOSTILE}`,
        sha256: EVIDENCE_SHA,
        sizeBytes: 128,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    warnings: [`Load warning ${HOSTILE}`],
  });
}

const LIFECYCLE: FindingLifecycleSummary = {
  total: 2,
  byStatus: { open: 1, confirmed: 0, 'false-positive': 0, fixed: 1, verified: 0 },
  active: 1,
  fixedPendingVerification: 1,
  verified: 0,
  falsePositive: 0,
  lastSeenAt: '2026-01-01T00:00:01.000Z',
};

const RECORD: FindingRecord = {
  finding: buildReport().findings[0] as FindingRecord['finding'],
  firstSeenAt: '2026-01-01T00:00:00.000Z',
  lastSeenAt: '2026-01-01T00:00:01.000Z',
  lastRunId: 'run_1',
  occurrences: 2,
  history: [
    {
      at: '2026-01-01T00:00:00.000Z',
      action: 'detected',
      to: 'open',
      actor: 'system',
      runId: 'run_1',
    },
    {
      at: '2026-01-01T00:00:01.000Z',
      action: 'status-change',
      from: 'open',
      to: 'confirmed',
      actor: 'user',
      note: `Confirmed ${HOSTILE}`,
    },
  ],
};

const VERIFICATION: EvidenceVerification = {
  checked: 1,
  verified: 1,
  entries: [{ id: 'evd_1', path: 'reports/runs/run_1/evidence/screenshot.png', status: 'verified' }],
};

describe('Markdown report', () => {
  it('renders dashboards, lifecycle, findings, evidence, and escapes hostile content', () => {
    const markdown = renderMarkdownReport({
      report: buildReport(),
      lifecycle: LIFECYCLE,
      lifecycleRecords: [RECORD],
      evidenceVerification: VERIFICATION,
      generatedAt: new Date('2026-01-02T00:00:00.000Z'),
    });

    expect(markdown).toContain('# Universal Web QA Report');
    expect(markdown).toContain('## Dashboard');
    expect(markdown).toContain('### Persistent finding lifecycle');
    expect(markdown).toContain('Occurrences: 2');
    expect(markdown).toContain('Integrity: 1 of 1 artifact(s) verified');
    expect(markdown).toContain('reports/runs/run_1/evidence/screenshot.png');
    expect(markdown).toContain('2026-01-02T00:00:00.000Z');
    expect(markdown).not.toContain('<script>');
    expect(markdown).toContain('\\<script\\>');
    expect(markdown).not.toContain('](javascript:');
    expect(markdown).toContain('A \\| table cell');
  });

  it('renders run-local findings without a lifecycle store', () => {
    const markdown = renderMarkdownReport({ report: buildReport(), generatedAt: new Date('2026-01-02T00:00:00.000Z') });
    expect(markdown).toContain('No persistent finding store was found');
    expect(markdown).toContain('Images');
  });
});

describe('HTML report', () => {
  it('is self-contained, CSP-constrained, and escapes all injected markup', () => {
    const html = renderHtmlReport({
      report: buildReport(),
      lifecycle: LIFECYCLE,
      lifecycleRecords: [RECORD],
      evidenceVerification: VERIFICATION,
      generatedAt: new Date('2026-01-02T00:00:00.000Z'),
    });

    expect(html).toContain('<!doctype html>');
    expect(html).toContain('Content-Security-Policy');
    expect(html).toContain("default-src 'none'");
    expect(html).toContain('<style>');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('src="http');
    expect(html).not.toContain('href="');
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    expect(html).toContain('class="badge priority-P0"');
    expect(html).toContain('class="badge status-open"');
    expect(html).toContain('Occurrences');
    expect(html).toContain('Lifecycle history');
    expect(html).toContain('integrity-verified');
    expect(html).toContain('2026-01-02T00:00:00.000Z');
  });
});

describe('JSON report', () => {
  it('serializes the validated run report', () => {
    const report = buildReport();
    expect(JSON.parse(renderJsonReport(report))).toEqual(report);
  });
});
