import {
  derivePriority,
  findingSchema,
  type Finding,
  type Severity,
  type VisualCapture,
} from '@uwqa/schemas';
import { ExecutionError, truncateText } from '@uwqa/shared';

const MAX_DESCRIPTION_CHARS = 8_000;
const MAX_REPRO_STEP_CHARS = 1_024;

export interface VisualFindingOptions {
  runId: string;
  now?: () => Date;
}

function pathLabel(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

function severityFor(capture: VisualCapture): Severity {
  if (capture.status === 'size-mismatch') return 'medium';
  return (capture.diffRatio ?? 0) > 0.1 ? 'high' : 'medium';
}

export function mapVisualMismatchToFinding(capture: VisualCapture, options: VisualFindingOptions): Finding | undefined {
  if (capture.status !== 'mismatch' && capture.status !== 'size-mismatch') return undefined;
  const createdAt = (options.now ?? (() => new Date()))().toISOString();
  const severity = severityFor(capture);
  const diff =
    capture.status === 'size-mismatch'
      ? 'The current screenshot dimensions differ from the approved baseline.'
      : `Pixel difference: ${capture.diffPixels ?? 0} pixel(s) (${((capture.diffRatio ?? 0) * 100).toFixed(2)}% of the image).`;

  const description = `${diff} Viewport: ${capture.viewport.label} (${capture.viewport.width}x${capture.viewport.height}). Browser: ${capture.browser}. Baseline SHA-256: ${capture.baselineSha256 ?? 'not recorded'}.`;
  const candidate = {
    id: `fnd_vis_${capture.key.slice(0, 16)}`,
    category: 'visual',
    title: truncateText(`Visual regression at ${pathLabel(capture.url)} (${capture.viewport.label})`, 256),
    description: truncateText(description, MAX_DESCRIPTION_CHARS),
    severity,
    priority: derivePriority(severity, 'high'),
    confidence: 'high' as const,
    status: 'open' as const,
    url: capture.url,
    files: [],
    recommendation: `Review the current screenshot and the approved baseline. If the change is intentional, approve the new baseline explicitly with: uwqa visual approve --from ${options.runId} --confirm. Never update baselines automatically.`,
    evidenceIds: [capture.evidenceId],
    tool: { id: 'uwqa-visual' },
    reproSteps: [
      truncateText(`Open ${capture.url}.`, MAX_REPRO_STEP_CHARS),
      `Set the viewport to ${capture.viewport.width}x${capture.viewport.height} in ${capture.browser}.`,
      `Compare against baseline ${capture.key}.`,
    ],
    remediation: { available: false },
    verification: 'unverified' as const,
    createdAt,
  };

  const parsed = findingSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new ExecutionError('Internal error: invalid visual regression finding', { cause: parsed.error });
  }
  return parsed.data;
}
