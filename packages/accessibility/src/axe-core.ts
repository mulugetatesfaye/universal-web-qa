import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import type { BrowserPage } from '@uwqa/browser';
import { derivePriority, findingSchema, type Finding, type Severity } from '@uwqa/schemas';
import {
  CapabilityError,
  ExecutionError,
  redactUrlCredentials,
  toErrorMessage,
  truncateText,
} from '@uwqa/shared';
import {
  axeResultsSchema,
  type AxeNode,
  type AxeResults,
  type AxeViolation,
} from './axe-schema.js';

const require = createRequire(import.meta.url);
const MAX_DESCRIPTION_CHARS = 8_000;
const MAX_RECOMMENDATION_CHARS = 8_000;
const MAX_REPRO_STEP_CHARS = 1_024;

export interface AxeCoreBundle {
  source: string;
  version?: string;
}

export interface AxePageAudit {
  results: AxeResults;
  violations: AxeViolation[];
  incompleteCount: number;
  toolVersion?: string;
  durationMs: number;
}

export async function loadAxeCoreBundle(): Promise<AxeCoreBundle> {
  let entry: string;
  try {
    entry = require.resolve('axe-core');
  } catch (error) {
    throw new CapabilityError('axe-core is not installed. Install it with: pnpm add -D axe-core', { cause: error });
  }

  try {
    const source = await readFile(entry, 'utf8');
    let version: string | undefined;
    try {
      const packagePath = require.resolve('axe-core/package.json');
      const parsed = JSON.parse(await readFile(packagePath, 'utf8')) as { version?: unknown };
      if (typeof parsed.version === 'string') version = parsed.version;
    } catch {
      // The bundle version is informational; the source is still usable.
    }
    return version === undefined ? { source } : { source, version };
  } catch (error) {
    throw new ExecutionError(`Unable to read the axe-core bundle: ${toErrorMessage(error)}`, { cause: error });
  }
}

export async function runAxeOnPage(page: BrowserPage, bundle: AxeCoreBundle): Promise<AxePageAudit> {
  const startedAt = performance.now();
  const rawUrl = page.url();
  const pageUrl = redactUrlCredentials(rawUrl);

  try {
    await page.injectScript(bundle.source);
  } catch (error) {
    throw new ExecutionError(`Unable to inject axe-core into ${pageUrl}: ${sanitizePageError(error, rawUrl, pageUrl)}`, {
      cause: error,
    });
  }

  let raw: unknown;
  try {
    raw = await page.evaluate(() => {
      const scope = globalThis as unknown as {
        axe?: { run(context: unknown, options: unknown): Promise<unknown> };
        document: unknown;
      };
      if (scope.axe === undefined) throw new Error('axe-core did not initialize in the page');
      return scope.axe.run(scope.document, { resultTypes: ['violations', 'incomplete'] });
    });
  } catch (error) {
    throw new ExecutionError(`axe-core failed on ${pageUrl}: ${sanitizePageError(error, rawUrl, pageUrl)}`, {
      cause: error,
    });
  }

  const parsed = axeResultsSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ExecutionError(`axe-core returned an unexpected result for ${pageUrl}`, { cause: parsed.error });
  }

  return {
    results: parsed.data,
    violations: parsed.data.violations,
    incompleteCount: parsed.data.incomplete?.length ?? 0,
    ...(bundle.version === undefined ? {} : { toolVersion: bundle.version }),
    durationMs: Math.round(performance.now() - startedAt),
  };
}

function sanitizePageError(error: unknown, rawUrl: string, redactedUrl: string): string {
  const message = toErrorMessage(error);
  return redactedUrl === rawUrl ? message : message.split(rawUrl).join(redactedUrl);
}

function severityForImpact(impact: string | null | undefined): Severity {
  switch (impact) {
    case 'critical':
      return 'critical';
    case 'serious':
      return 'high';
    case 'moderate':
      return 'medium';
    case 'minor':
      return 'low';
    default:
      return 'medium';
  }
}

function selectorLabel(node: AxeNode): string {
  return node.target
    .map((selector) => (Array.isArray(selector) ? selector.join(' ') : selector))
    .join(' ');
}

function stableFindingId(pageUrl: string, ruleId: string): string {
  const digest = createHash('sha256').update(`${pageUrl}\n${ruleId}`).digest('hex').slice(0, 16);
  return `fnd_axe_${digest}`;
}

export interface AxeFindingOptions {
  pageUrl: string;
  evidenceIds: readonly string[];
  toolVersion?: string;
  now?: () => Date;
}

export function mapAxeViolationsToFindings(
  violations: readonly AxeViolation[],
  options: AxeFindingOptions,
): Finding[] {
  const now = options.now ?? (() => new Date());
  const createdAt = now().toISOString();
  const findings: Finding[] = [];

  for (const violation of violations) {
    const examples = violation.nodes
      .slice(0, 5)
      .map((node) => truncateText(selectorLabel(node), 200))
      .filter((label) => label.length > 0);
    const descriptionParts = [
      violation.description,
      `Impact: ${violation.impact ?? 'unknown'}.`,
      `Affected elements: ${violation.nodes.length}.`,
    ];
    if (examples.length > 0) {
      const extra = violation.nodes.length > examples.length ? ` (+${violation.nodes.length - examples.length} more)` : '';
      descriptionParts.push(`Examples: ${examples.join(' | ')}${extra}.`);
    }

    const severity = severityForImpact(violation.impact);
    const candidate = {
      id: stableFindingId(options.pageUrl, violation.id),
      category: 'accessibility',
      title: truncateText(violation.help, 256),
      description: truncateText(descriptionParts.join(' '), MAX_DESCRIPTION_CHARS),
      severity,
      priority: derivePriority(severity, 'high'),
      confidence: 'high' as const,
      status: 'open' as const,
      url: options.pageUrl,
      files: [],
      recommendation: truncateText(
        `Fix every element that fails "${violation.help}" (rule ${violation.id}). Guidance: ${violation.helpUrl}`,
        MAX_RECOMMENDATION_CHARS,
      ),
      evidenceIds: [...options.evidenceIds],
      ...(options.toolVersion === undefined ? {} : { tool: { id: 'axe-core', version: options.toolVersion } }),
      reproSteps: [
        truncateText(`Open ${options.pageUrl}.`, MAX_REPRO_STEP_CHARS),
        truncateText(`Run axe-core rule "${violation.id}".`, MAX_REPRO_STEP_CHARS),
      ],
      remediation: { available: false },
      verification: 'unverified' as const,
      createdAt,
    };

    const parsed = findingSchema.safeParse(candidate);
    if (!parsed.success) {
      throw new ExecutionError(`Internal error: invalid accessibility finding for rule "${violation.id}"`, {
        cause: parsed.error,
      });
    }
    findings.push(parsed.data);
  }

  return findings;
}
