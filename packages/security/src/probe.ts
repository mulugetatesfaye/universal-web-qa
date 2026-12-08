import type { BrowserPage } from '@uwqa/browser';
import { ExecutionError, truncateText } from '@uwqa/shared';
import type {
  SecurityDomProbe,
  SecurityFormObservation,
  SecurityMixedContent,
  SecurityMixedContentKind,
} from './types.js';

const MAX_MIXED_CONTENT = 20;
const MAX_FORMS = 20;
const MAX_URL_CHARS = 2_048;

function isMixedContent(value: unknown): value is SecurityMixedContent {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.tag === 'string' &&
    (candidate.kind === 'active' || candidate.kind === 'passive') &&
    typeof candidate.url === 'string'
  );
}

function isFormObservation(value: unknown): value is SecurityFormObservation {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.action === 'string' &&
    typeof candidate.method === 'string' &&
    typeof candidate.hasPassword === 'boolean'
  );
}

function isProbeResult(value: unknown): value is SecurityDomProbe {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.metaCsp === 'boolean' &&
    Array.isArray(candidate.mixedContent) &&
    candidate.mixedContent.every(isMixedContent) &&
    Array.isArray(candidate.forms) &&
    candidate.forms.every(isFormObservation)
  );
}

export async function probeSecurityPage(page: BrowserPage): Promise<SecurityDomProbe> {
  let raw: unknown;
  try {
    raw = await page.evaluate((limits: { mixedContent: number; forms: number }) => {
      const scope = globalThis as unknown as {
        document: {
          location: { href: string };
          querySelectorAll(selector: string): Iterable<DomElement>;
        };
      };

      interface DomElement {
        tagName: string;
        getAttribute(name: string): string | null;
        querySelector(selector: string): DomElement | null;
      }

      const document = scope.document;
      const pageUrl = document.location.href;
      const mixedContent: { tag: string; kind: 'active' | 'passive'; url: string }[] = [];
      const activeTags = ['script', 'iframe', 'object', 'embed'];

      for (const element of document.querySelectorAll(
        'script[src], iframe[src], object[data], embed[src], img[src], link[href], source[src], video[src], audio[src], track[src]',
      )) {
        if (mixedContent.length >= limits.mixedContent) break;
        const tag = element.tagName.toLowerCase();
        const rawUrl = tag === 'object' ? element.getAttribute('data') : element.getAttribute('src') ?? element.getAttribute('href');
        if (rawUrl === null || rawUrl.trim() === '') continue;
        let resolved: string;
        try {
          resolved = new URL(rawUrl, pageUrl).href;
        } catch {
          continue;
        }
        if (!resolved.toLowerCase().startsWith('http:')) continue;
        mixedContent.push({
          tag,
          kind: activeTags.includes(tag) ? 'active' : 'passive',
          url: resolved,
        });
      }

      const forms: { action: string; method: string; hasPassword: boolean }[] = [];
      for (const form of document.querySelectorAll('form')) {
        if (forms.length >= limits.forms) break;
        const rawAction = form.getAttribute('action') ?? '';
        let action: string;
        try {
          action = new URL(rawAction.length === 0 ? pageUrl : rawAction, pageUrl).href;
        } catch {
          action = rawAction;
        }
        forms.push({
          action,
          method: (form.getAttribute('method') ?? 'get').toUpperCase(),
          hasPassword: form.querySelector('input[type="password"]') !== null,
        });
      }

      let metaCsp = false;
      for (const meta of document.querySelectorAll('meta[http-equiv]')) {
        const httpEquiv = meta.getAttribute('http-equiv');
        if (httpEquiv !== null && httpEquiv.trim().toLowerCase() === 'content-security-policy') {
          metaCsp = true;
          break;
        }
      }

      return { metaCsp, mixedContent, forms };
    }, { mixedContent: MAX_MIXED_CONTENT, forms: MAX_FORMS });
  } catch (error) {
    throw new ExecutionError(
      `Passive security probe failed: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }

  if (!isProbeResult(raw)) {
    throw new ExecutionError('Passive security probe returned an unexpected result');
  }

  const mixedContent = raw.mixedContent.slice(0, MAX_MIXED_CONTENT).map((entry) => ({
    tag: entry.tag.slice(0, 32),
    kind: entry.kind as SecurityMixedContentKind,
    url: truncateText(entry.url, MAX_URL_CHARS),
  }));
  const forms = raw.forms.slice(0, MAX_FORMS).map((form) => ({
    action: truncateText(form.action, MAX_URL_CHARS),
    method: form.method.slice(0, 16).toUpperCase(),
    hasPassword: form.hasPassword,
  }));

  return { metaCsp: raw.metaCsp, mixedContent, forms };
}
