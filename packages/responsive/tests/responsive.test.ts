import { describe, expect, it } from 'vitest';
import {
  mapResponsiveCheckToFindings,
  probeResponsivePage,
  responsiveEvidenceNeeded,
  type ResponsivePageCheck,
} from '@uwqa/responsive';
import { FakePage, type FakePageBehavior } from '../../../tests/helpers/fake-browser.js';

const MOBILE = { label: 'mobile-360', width: 360, height: 800 };
const DESKTOP = { label: 'desktop-1280', width: 1280, height: 800 };
const FIXED_NOW = () => new Date('2026-01-01T00:00:00.000Z');

function fakePage(behavior: FakePageBehavior): FakePage {
  return new FakePage(() => behavior);
}

function check(overrides: Partial<ResponsivePageCheck>): ResponsivePageCheck {
  return {
    url: 'http://site.test/',
    viewport: MOBILE,
    probe: {
      viewportWidth: 360,
      scrollWidth: 360,
      horizontalOverflowPx: 0,
      hasViewportMeta: true,
      viewportMeta: 'width=device-width, initial-scale=1',
      offenders: [],
    },
    ...overrides,
  };
}

describe('responsive probe', () => {
  it('measures horizontal overflow and viewport meta data', async () => {
    const probe = await probeResponsivePage(
      fakePage({
        responsive: {
          viewportWidth: 360,
          scrollWidth: 420,
          viewportMeta: null,
          offenders: [{ selector: 'div.wide', overflowPx: 60 }],
        },
      }),
    );

    expect(probe).toEqual({
      viewportWidth: 360,
      scrollWidth: 420,
      horizontalOverflowPx: 60,
      hasViewportMeta: false,
      offenders: [{ selector: 'div.wide', overflowPx: 60 }],
    });
  });

  it('normalizes and bounds probe data', async () => {
    const probe = await probeResponsivePage(
      fakePage({
        responsive: {
          viewportWidth: 360.4,
          scrollWidth: 360.2,
          viewportMeta: `width=${'a'.repeat(2_000)}`,
          offenders: Array.from({ length: 12 }, (_, index) => ({
            selector: `div.offender-${index}`,
            overflowPx: index + 0.6,
          })),
        },
      }),
    );

    expect(probe.viewportWidth).toBe(360);
    expect(probe.horizontalOverflowPx).toBe(0);
    expect(probe.viewportMeta?.length).toBe(1_024);
    expect(probe.offenders).toHaveLength(10);
    expect(probe.offenders[0]).toEqual({ selector: 'div.offender-0', overflowPx: 1 });
  });

  it('rejects unexpected probe results', async () => {
    const page = new FakePage(() => ({ links: [] }));
    await expect(probeResponsivePage(page)).rejects.toThrow(/unexpected result/);
  });
});

describe('responsive finding mapping', () => {
  it('creates overflow and missing viewport meta findings at mobile widths', () => {
    const findings = mapResponsiveCheckToFindings(
      check({
        probe: {
          viewportWidth: 360,
          scrollWidth: 600,
          horizontalOverflowPx: 240,
          hasViewportMeta: false,
          offenders: [{ selector: 'div.hero', overflowPx: 240 }],
          viewportMeta: undefined,
        },
      }),
      { evidenceIds: ['evd_1'], failOnOverflow: true, now: FIXED_NOW },
    );

    expect(findings).toHaveLength(2);
    const overflow = findings.find((finding) => finding.title.includes('Horizontal overflow'));
    expect(overflow).toMatchObject({
      category: 'responsive',
      severity: 'high',
      status: 'open',
      url: 'http://site.test/',
      evidenceIds: ['evd_1'],
      tool: { id: 'uwqa-responsive' },
    });
    expect(overflow?.description).toContain('240px of horizontal overflow');
    expect(overflow?.description).toContain('div.hero (+240px)');

    const meta = findings.find((finding) => finding.title.includes('Missing device-width'));
    expect(meta).toMatchObject({ category: 'responsive', severity: 'medium' });
    expect(meta?.description).toContain('No viewport meta tag');
  });

  it('does not create a missing-meta finding at desktop widths', () => {
    const findings = mapResponsiveCheckToFindings(
      check({
        viewport: DESKTOP,
        probe: {
          viewportWidth: 1280,
          scrollWidth: 1280,
          horizontalOverflowPx: 0,
          hasViewportMeta: false,
          offenders: [],
        },
      }),
      { evidenceIds: [], failOnOverflow: true, now: FIXED_NOW },
    );
    expect(findings).toEqual([]);
  });

  it('suppresses overflow findings when failOnOverflow is false but keeps evidence decisions separate', () => {
    const overflowCheck = check({
      probe: {
        viewportWidth: 360,
        scrollWidth: 420,
        horizontalOverflowPx: 60,
        hasViewportMeta: true,
        viewportMeta: 'width=device-width',
        offenders: [],
      },
    });
    expect(mapResponsiveCheckToFindings(overflowCheck, { evidenceIds: [], failOnOverflow: false })).toEqual([]);
    expect(responsiveEvidenceNeeded(overflowCheck, false)).toBe(false);
    expect(responsiveEvidenceNeeded(overflowCheck, true)).toBe(true);
  });

  it('accepts a valid viewport meta tag without a finding', () => {
    const findings = mapResponsiveCheckToFindings(
      check({ probe: { ...check({}).probe!, viewportMeta: 'initial-scale=1, width=device-width' } }),
      { evidenceIds: [], failOnOverflow: true },
    );
    expect(findings).toEqual([]);
  });
});
