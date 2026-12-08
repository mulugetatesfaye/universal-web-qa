import { createHash } from 'node:crypto';
import { derivePriority, findingSchema, type BrowserEngine, type Finding } from '@uwqa/schemas';
import { ExecutionError, truncateText } from '@uwqa/shared';

const MAX_DESCRIPTION_CHARS = 8_000;
const MAX_REPRO_STEP_CHARS = 1_024;

export interface CompatibilityFailureInput {
  browser: BrowserEngine;
  pageUrl: string;
  error: string;
  evidenceIds?: readonly string[];
  now?: () => Date;
}

function stableFindingId(browser: string, pageUrl: string): string {
  const digest = createHash('sha256').update(`${browser}\n${pageUrl}`).digest('hex').slice(0, 16);
  return `fnd_comp_${digest}`;
}

export function mapCompatibilityFailureToFinding(input: CompatibilityFailureInput): Finding {
  const createdAt = (input.now ?? (() => new Date()))().toISOString();
  const candidate = {
    id: stableFindingId(input.browser, input.pageUrl),
    category: 'compatibility',
    title: truncateText(`Page failed in ${input.browser}`, 256),
    description: truncateText(
      `${input.pageUrl} failed during the ${input.browser} compatibility pass: ${input.error}`,
      MAX_DESCRIPTION_CHARS,
    ),
    severity: 'high' as const,
    priority: derivePriority('high', 'high'),
    confidence: 'high' as const,
    status: 'open' as const,
    url: input.pageUrl,
    files: [],
    recommendation:
      'Reproduce the page in the affected browser, check for unsupported APIs or rendering errors, and add a browser-specific fallback or polyfill. Do not assume Chromium behavior is portable.',
    evidenceIds: [...(input.evidenceIds ?? [])],
    tool: { id: 'uwqa-compatibility' },
    reproSteps: [
      truncateText(`Open ${input.pageUrl} in ${input.browser}.`, MAX_REPRO_STEP_CHARS),
      'Check navigation, rendering, and browser console errors.',
      'Compare the result with the same page in Chromium.',
    ],
    remediation: { available: false },
    verification: 'unverified' as const,
    createdAt,
  };

  const parsed = findingSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new ExecutionError('Internal error: invalid compatibility finding', { cause: parsed.error });
  }
  return parsed.data;
}
