import { describe, expect, it } from 'vitest';
import {
  axeResultsSchema,
  loadAxeCoreBundle,
  mapAxeViolationsToFindings,
  runAxeOnPage,
  type AxeViolation,
} from '@uwqa/accessibility';
import { FakePage, FAKE_AXE_BUNDLE, axeViolationResult } from '../../../tests/helpers/fake-browser.js';

function violationsFromFixture(url: string, impact: string | null = 'critical'): AxeViolation[] {
  return axeResultsSchema.parse(axeViolationResult(url, { impact })).violations;
}

describe('runAxeOnPage', () => {
  it('injects axe-core, runs it, and returns parsed violations', async () => {
    const page = new FakePage(() => ({ axeResults: axeViolationResult('https://site.test/') }));
    const audit = await runAxeOnPage(page, FAKE_AXE_BUNDLE);

    expect(page.injected).toBe(true);
    expect(audit.violations).toHaveLength(1);
    expect(audit.violations[0]?.id).toBe('image-alt');
    expect(audit.incompleteCount).toBe(0);
    expect(audit.toolVersion).toBe('4.14.1');
    expect(audit.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('rejects malformed axe output and page errors', async () => {
    const malformed = new FakePage(() => ({ axeResults: { violations: 'not-an-array' } }));
    await expect(runAxeOnPage(malformed, FAKE_AXE_BUNDLE)).rejects.toMatchObject({ code: 'EXECUTION' });

    const failing = new FakePage(() => ({ axeError: 'axe bootstrap failed' }));
    await expect(runAxeOnPage(failing, FAKE_AXE_BUNDLE)).rejects.toMatchObject({ code: 'EXECUTION' });
  });

  it('redacts secret query values echoed in page errors', async () => {
    const secretUrl = 'https://site.test/?token=supersecret';
    const failing = new FakePage(() => ({ axeError: `axe failed for ${secretUrl}` }));
    await failing.goto(secretUrl);

    const error = await runAxeOnPage(failing, FAKE_AXE_BUNDLE).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain('supersecret');
    expect((error as Error).message).toContain('REDACTED');
  });

  it('loads the real axe-core bundle', async () => {
    const bundle = await loadAxeCoreBundle();
    expect(bundle.source.length).toBeGreaterThan(1000);
    expect(bundle.version).toBe('4.14.1');
  });
});

describe('axe violation mapping', () => {
  it('maps impacts to severities and produces deterministic findings', () => {
    expect(violationsFromFixture('https://site.test/', 'critical')[0]).toBeDefined();
    const mapping: Array<[string | null, string]> = [
      ['critical', 'critical'],
      ['serious', 'high'],
      ['moderate', 'medium'],
      ['minor', 'low'],
      [null, 'medium'],
    ];

    for (const [impact, severity] of mapping) {
      const violations = violationsFromFixture('https://site.test/page', impact);
      const findings = mapAxeViolationsToFindings(violations, {
        pageUrl: 'https://site.test/page',
        evidenceIds: ['evd_audit', 'evd_screenshot'],
        toolVersion: '4.14.1',
        now: () => new Date('2026-01-01T00:00:00.000Z'),
      });
      expect(findings).toHaveLength(1);
      const finding = findings[0];
      expect(finding?.severity).toBe(severity);
      expect(finding?.category).toBe('accessibility');
      expect(finding?.title).toBe('Images must have alternate text');
      expect(finding?.url).toBe('https://site.test/page');
      expect(finding?.evidenceIds).toEqual(['evd_audit', 'evd_screenshot']);
      expect(finding?.tool).toEqual({ id: 'axe-core', version: '4.14.1' });
      expect(finding?.remediation.available).toBe(false);
      expect(finding?.verification).toBe('unverified');
      expect(finding?.description).toContain('Affected elements: 1');
      expect(finding?.recommendation).toContain('dequeuniversity.com');
      expect(finding?.createdAt).toBe('2026-01-01T00:00:00.000Z');
    }
  });

  it('uses stable IDs per page and rule and separates pages', () => {
    const [violation] = violationsFromFixture('https://site.test/a');
    if (violation === undefined) throw new Error('fixture missing violation');
    const first = mapAxeViolationsToFindings([violation], {
      pageUrl: 'https://site.test/a',
      evidenceIds: [],
    })[0];
    const second = mapAxeViolationsToFindings([violation], {
      pageUrl: 'https://site.test/a',
      evidenceIds: [],
    })[0];
    const otherPage = mapAxeViolationsToFindings([violation], {
      pageUrl: 'https://site.test/b',
      evidenceIds: [],
    })[0];

    expect(first?.id).toMatch(/^fnd_axe_[a-f0-9]{16}$/);
    expect(first?.id).toBe(second?.id);
    expect(first?.id).not.toBe(otherPage?.id);
  });
});
