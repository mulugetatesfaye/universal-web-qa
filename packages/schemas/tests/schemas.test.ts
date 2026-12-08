import { describe, expect, it } from 'vitest';
import {
  configSchema,
  derivePriority,
  evidenceRefSchema,
  findingSchema,
  moduleIdSchema,
  projectProfileSchema,
  toolStatusSchema,
} from '@uwqa/schemas';
import type { UwqaConfig } from '@uwqa/schemas';

function validConfig(): UwqaConfig {
  return {
    version: 1,
    project: { root: '.' },
    modules: ['functional'],
    crawl: {
      enabled: true,
      maxPages: 10,
      maxDepth: 2,
      pageTimeoutMs: 5_000,
      excludePatterns: [],
      allowExternalDomains: [],
    },
    viewports: [{ label: 'mobile', width: 360, height: 800 }],
    security: {
      enabled: true,
      passiveOnly: true,
      allowActiveScanning: false,
      allowDestructiveTests: false,
      allowLoadTests: false,
      allowedScanTargets: [],
      maxPages: 100,
      detectTools: true,
    },
    api: {
      enabled: false,
      maxOperations: 25,
      timeoutMs: 10_000,
    },
    logging: { level: 'info' },
    reporting: { outputDir: '.uwqa/reports', formats: ['json'] },
    remediation: { requireApproval: true, allowPatchesOutsideProject: false },
    performance: {
      enabled: false,
      maxPages: 10,
      formFactor: 'mobile',
      budgets: { performanceScore: 90, lcpMs: 2_500, cls: 0.1, tbtMs: 200 },
    },
    responsive: { enabled: false, viewports: ['mobile'], failOnOverflow: true },
    visual: { enabled: false, baselineDir: '.uwqa/visual-baselines', viewports: ['mobile'], threshold: 0.01 },
    compatibility: { enabled: false, browsers: ['chromium'] },
  };
}

describe('config schema', () => {
  it('accepts a valid configuration', () => {
    expect(configSchema.safeParse(validConfig()).success).toBe(true);
  });

  it('rejects non-http base URLs', () => {
    const config = { ...validConfig(), project: { root: '.', baseUrl: 'ftp://example.test' } };
    expect(configSchema.safeParse(config).success).toBe(false);
  });

  it('cannot be configured to skip remediation approval', () => {
    const config = validConfig();
    const tampered = { ...config, remediation: { requireApproval: false, allowPatchesOutsideProject: false } };
    expect(configSchema.safeParse(tampered).success).toBe(false);
  });

  it('rejects unknown module ids', () => {
    expect(moduleIdSchema.safeParse('functional').success).toBe(true);
    expect(moduleIdSchema.safeParse('everything').success).toBe(false);
  });
});

describe('tool status schema', () => {
  const base = {
    id: 'playwright',
    name: 'Playwright',
    category: 'browser',
    capabilities: ['screenshots'],
    platforms: ['linux'],
    installMethod: 'dependency',
    checkedAt: '2026-01-01T00:00:00.000Z',
  };

  it('accepts a consistent available status', () => {
    expect(toolStatusSchema.safeParse({ ...base, status: 'available', available: true }).success).toBe(true);
  });

  it('rejects an inconsistency between status and available', () => {
    expect(toolStatusSchema.safeParse({ ...base, status: 'available', available: false }).success).toBe(false);
  });
});

describe('finding and evidence schemas', () => {
  it('accepts a complete finding', () => {
    const finding = {
      id: 'fnd_1',
      category: 'ui',
      title: 'Horizontal overflow',
      description: 'The page overflows horizontally at 360px.',
      severity: 'medium',
      confidence: 'confirmed',
      status: 'open',
      url: 'https://example.test/',
      files: ['src/app.css'],
      recommendation: 'Constrain the container width.',
      evidenceIds: ['evd_1'],
      reproSteps: ['Open the page at 360px width.'],
      remediation: { available: true, kind: 'code' },
      verification: 'unverified',
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    expect(findingSchema.safeParse(finding).success).toBe(true);
  });

  it('derives a deterministic priority from severity and confidence', () => {
    expect(derivePriority('critical', 'high')).toBe('P0');
    expect(derivePriority('critical', 'medium')).toBe('P1');
    expect(derivePriority('high', 'high')).toBe('P1');
    expect(derivePriority('medium', 'low')).toBe('P4');
    expect(derivePriority('informational', 'confirmed')).toBe('P4');
  });

  it('rejects unknown severities', () => {
    expect(
      findingSchema.safeParse({
        id: 'fnd_1',
        category: 'ui',
        title: 'x',
        description: 'x',
        severity: 'catastrophic',
        confidence: 'confirmed',
        status: 'open',
        files: [],
        recommendation: 'x',
        evidenceIds: [],
        reproSteps: [],
        remediation: { available: false },
        verification: 'unverified',
        createdAt: '2026-01-01T00:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('requires valid SHA-256 digests in evidence references', () => {
    const evidence = {
      id: 'evd_1',
      kind: 'screenshot',
      path: 'screenshots/home.png',
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    expect(evidenceRefSchema.safeParse(evidence).success).toBe(true);
    expect(evidenceRefSchema.safeParse({ ...evidence, sha256: 'not-a-digest' }).success).toBe(false);
  });
});

describe('project profile schema', () => {
  it('requires route paths to start with a slash', () => {
    const profile = {
      schemaVersion: 1,
      root: '/tmp/project',
      framework: { id: 'unknown', confidence: 'low', evidence: [] },
      languages: [],
      scripts: {},
      sourceDirs: [],
      routeHints: [
        { path: 'no-slash', kind: 'page', source: 'static-source', confidence: 'medium' },
      ],
      routeInventoryComplete: false,
      apiSpecs: [],
      envVarNames: [],
      authReferences: [],
      dataReferences: [],
      ciWorkflows: [],
      testFrameworks: [],
      testPaths: [],
      generatedAt: '2026-01-01T00:00:00.000Z',
      warnings: [],
    };
    expect(projectProfileSchema.safeParse(profile).success).toBe(false);
  });
});
