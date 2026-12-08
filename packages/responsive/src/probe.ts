import type { BrowserPage } from '@uwqa/browser';
import { ExecutionError } from '@uwqa/shared';
import type { ResponsiveOffender, ResponsiveProbe } from './types.js';

const MAX_OFFENDERS = 10;
const MAX_META_CHARS = 1_024;
const MAX_SELECTOR_CHARS = 512;

interface ProbeResult {
  viewportWidth: number;
  scrollWidth: number;
  viewportMeta: string | null;
  offenders: ResponsiveOffender[];
}

function isProbeResult(value: unknown): value is ProbeResult {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.viewportWidth === 'number' &&
    typeof candidate.scrollWidth === 'number' &&
    (typeof candidate.viewportMeta === 'string' || candidate.viewportMeta === null) &&
    Array.isArray(candidate.offenders)
  );
}

export async function probeResponsivePage(page: BrowserPage): Promise<ResponsiveProbe> {
  let raw: unknown;
  try {
    raw = await page.evaluate((maxOffenders: number) => {
      const scope = globalThis as unknown as {
        innerWidth: number;
        document: {
          documentElement: { scrollWidth: number } | null;
          body: { scrollWidth: number; querySelectorAll(selector: string): Iterable<DomElement> } | null;
          querySelector(selector: string): DomElement | null;
        };
      };

      interface DomElement {
        tagName: string;
        id: string;
        className: string;
        getAttribute(name: string): string | null;
        getBoundingClientRect(): { left: number; right: number };
      }

      const viewportWidth = scope.innerWidth;
      const documentElement = scope.document.documentElement;
      const body = scope.document.body;
      const scrollWidth = Math.max(
        viewportWidth,
        documentElement?.scrollWidth ?? 0,
        body?.scrollWidth ?? 0,
      );

      const meta = scope.document.querySelector('meta[name="viewport"]');
      const viewportMeta = meta?.getAttribute('content') ?? null;
      const offenders: ResponsiveOffender[] = [];

      if (body !== null) {
        for (const element of body.querySelectorAll('body *')) {
          if (offenders.length >= maxOffenders) break;
          const rect = element.getBoundingClientRect();
          const overflowPx = Math.max(0, rect.right - viewportWidth, -rect.left);
          if (overflowPx <= 1) continue;
          const tag = element.tagName.toLowerCase();
          const id = element.id.length > 0 ? `#${element.id}` : '';
          const classes = element.className
            .trim()
            .split(/\s+/)
            .filter((name) => name.length > 0)
            .slice(0, 2)
            .map((name) => `.${name}`)
            .join('');
          offenders.push({
            selector: `${tag}${id}${classes}`.slice(0, 512),
            overflowPx: Math.round(overflowPx),
          });
        }
      }

      return { viewportWidth, scrollWidth, viewportMeta, offenders };
    }, MAX_OFFENDERS);
  } catch (error) {
    throw new ExecutionError(`Responsive probe failed: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }

  if (!isProbeResult(raw)) {
    throw new ExecutionError('Responsive probe returned an unexpected result');
  }

  const offenders = raw.offenders
    .filter(
      (offender): offender is ResponsiveOffender =>
        typeof offender === 'object' &&
        offender !== null &&
        typeof offender.selector === 'string' &&
        typeof offender.overflowPx === 'number',
    )
    .slice(0, MAX_OFFENDERS)
    .map((offender) => ({
      selector: offender.selector.slice(0, MAX_SELECTOR_CHARS),
      overflowPx: Math.max(0, Math.round(offender.overflowPx)),
    }));

  return {
    viewportWidth: Math.max(0, Math.round(raw.viewportWidth)),
    scrollWidth: Math.max(0, Math.round(raw.scrollWidth)),
    horizontalOverflowPx: Math.max(0, Math.round(raw.scrollWidth - raw.viewportWidth)),
    hasViewportMeta: raw.viewportMeta !== null,
    ...(raw.viewportMeta === null ? {} : { viewportMeta: raw.viewportMeta.slice(0, MAX_META_CHARS) }),
    offenders,
  };
}
