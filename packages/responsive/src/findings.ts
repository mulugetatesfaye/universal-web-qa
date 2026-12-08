import { createHash } from 'node:crypto';
import { derivePriority, findingSchema, type Finding } from '@uwqa/schemas';
import { truncateText } from '@uwqa/shared';
import type { ResponsivePageCheck } from './types.js';

const MAX_DESCRIPTION_CHARS = 8_000;
const MAX_RECOMMENDATION_CHARS = 8_000;
const MAX_REPRO_STEP_CHARS = 1_024;
const MOBILE_MAX_WIDTH = 768;

export interface ResponsiveFindingOptions {
  evidenceIds: readonly string[];
  failOnOverflow: boolean;
  now?: () => Date;
}

function stableFindingId(url: string, viewportLabel: string, check: string): string {
  const digest = createHash('sha256').update(`${url}\n${viewportLabel}\n${check}`).digest('hex').slice(0, 16);
  return `fnd_resp_${digest}`;
}

function validViewportMeta(value: string | undefined): boolean {
  if (value === undefined) return false;
  return /(?:^|[,;\s])width\s*=\s*device-width(?:$|[,;\s])/i.test(value);
}

function offenderSummary(check: ResponsivePageCheck): string {
  if (check.probe === undefined || check.probe.offenders.length === 0) return '';
  const examples = check.probe.offenders
    .map((offender) => `${offender.selector} (+${offender.overflowPx}px)`)
    .join(', ');
  return ` Elements extending beyond the viewport: ${examples}.`;
}

export function mapResponsiveCheckToFindings(
  check: ResponsivePageCheck,
  options: ResponsiveFindingOptions,
): Finding[] {
  if (check.probe === undefined) return [];
  const createdAt = (options.now ?? (() => new Date()))().toISOString();
  const viewport = check.viewport;
  const findings: Finding[] = [];

  if (options.failOnOverflow && check.probe.horizontalOverflowPx > 1) {
    const severity = check.probe.horizontalOverflowPx > 200 ? 'high' : 'medium';
    const description = truncateText(
      `At ${viewport.width}x${viewport.height}, the document is ${check.probe.scrollWidth}px wide, producing ${check.probe.horizontalOverflowPx}px of horizontal overflow.${offenderSummary(check)}`,
      MAX_DESCRIPTION_CHARS,
    );
    findings.push(
      findingSchema.parse({
        id: stableFindingId(check.url, viewport.label, 'horizontal-overflow'),
        category: 'responsive',
        title: truncateText(`Horizontal overflow at ${viewport.label} (${viewport.width}px)`, 256),
        description,
        severity,
        priority: derivePriority(severity, 'high'),
        confidence: 'high',
        status: 'open',
        url: check.url,
        files: [],
        recommendation: truncateText(
          'Constrain layout containers with max-width: 100%, avoid fixed widths wider than the viewport, and allow images, grids, and long words to wrap or shrink.',
          MAX_RECOMMENDATION_CHARS,
        ),
        evidenceIds: [...options.evidenceIds],
        tool: { id: 'uwqa-responsive' },
        reproSteps: [
          truncateText(`Open ${check.url}.`, MAX_REPRO_STEP_CHARS),
          truncateText(`Set the browser viewport to ${viewport.width}x${viewport.height}.`, MAX_REPRO_STEP_CHARS),
          'Check for horizontal scrolling or content clipped beyond the right edge.',
        ],
        remediation: { available: false },
        verification: 'unverified',
        createdAt,
      }),
    );
  }

  if (viewport.width <= MOBILE_MAX_WIDTH && !validViewportMeta(check.probe.viewportMeta)) {
    const description =
      check.probe.viewportMeta === undefined
        ? 'No viewport meta tag was found. Mobile browsers may render the page at a desktop width and scale it down.'
        : `The viewport meta tag does not set width=device-width: ${check.probe.viewportMeta}`;
    findings.push(
      findingSchema.parse({
        id: stableFindingId(check.url, viewport.label, 'viewport-meta'),
        category: 'responsive',
        title: truncateText(`Missing device-width viewport meta at ${viewport.label}`, 256),
        description: truncateText(description, MAX_DESCRIPTION_CHARS),
        severity: 'medium',
        priority: derivePriority('medium', 'high'),
        confidence: 'high',
        status: 'open',
        url: check.url,
        files: [],
        recommendation:
          'Add <meta name="viewport" content="width=device-width, initial-scale=1"> and verify the layout without browser page scaling.',
        evidenceIds: [...options.evidenceIds],
        tool: { id: 'uwqa-responsive' },
        reproSteps: [
          truncateText(`Open ${check.url}.`, MAX_REPRO_STEP_CHARS),
          truncateText(`Use a device viewport of ${viewport.width}x${viewport.height}.`, MAX_REPRO_STEP_CHARS),
          'Inspect the document head for a viewport meta tag with width=device-width.',
        ],
        remediation: { available: false },
        verification: 'unverified',
        createdAt,
      }),
    );
  }

  return findings;
}

export function responsiveEvidenceNeeded(check: ResponsivePageCheck, failOnOverflow: boolean): boolean {
  if (check.probe === undefined) return false;
  const overflow = failOnOverflow && check.probe.horizontalOverflowPx > 1;
  const meta = check.viewport.width <= MOBILE_MAX_WIDTH && !validViewportMeta(check.probe.viewportMeta);
  return overflow || meta;
}
