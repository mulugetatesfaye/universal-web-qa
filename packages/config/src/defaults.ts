import type { UwqaConfig, Viewport } from '@uwqa/schemas';
import { MODULE_IDS } from '@uwqa/schemas';

export const DEFAULT_VIEWPORTS: Viewport[] = [
  { label: 'mobile-360', width: 360, height: 800 },
  { label: 'mobile-390', width: 390, height: 844 },
  { label: 'tablet-768', width: 768, height: 1024 },
  { label: 'laptop-1024', width: 1024, height: 768 },
  { label: 'desktop-1280', width: 1280, height: 800 },
  { label: 'desktop-1440', width: 1440, height: 900 },
];

export interface DefaultConfigOptions {
  projectRoot?: string;
  projectName?: string;
  baseUrl?: string;
}

export function createDefaultConfig(options: DefaultConfigOptions = {}): UwqaConfig {
  return {
    version: 1,
    project: {
      root: options.projectRoot ?? '.',
      ...(options.projectName === undefined ? {} : { name: options.projectName }),
      ...(options.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }),
    },
    modules: [...MODULE_IDS],
    crawl: {
      enabled: true,
      maxPages: 50,
      maxDepth: 4,
      pageTimeoutMs: 30_000,
      excludePatterns: [],
      allowExternalDomains: [],
    },
    viewports: DEFAULT_VIEWPORTS.map((viewport) => ({ ...viewport })),
    performance: {
      enabled: false,
      maxPages: 10,
      formFactor: 'mobile',
      budgets: {
        performanceScore: 90,
        lcpMs: 2_500,
        cls: 0.1,
        tbtMs: 200,
      },
    },
    responsive: {
      enabled: false,
      viewports: DEFAULT_VIEWPORTS.map((viewport) => viewport.label),
      failOnOverflow: true,
    },
    visual: {
      enabled: false,
      baselineDir: '.uwqa/visual-baselines',
      viewports: ['mobile-360', 'tablet-768', 'desktop-1280'],
      threshold: 0.01,
    },
    compatibility: {
      enabled: false,
      browsers: ['chromium', 'firefox', 'webkit'],
    },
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
    logging: {
      level: 'info',
    },
    reporting: {
      outputDir: '.uwqa/reports',
      formats: ['json', 'markdown', 'html'],
    },
    remediation: {
      requireApproval: true,
      allowPatchesOutsideProject: false,
    },
  };
}
