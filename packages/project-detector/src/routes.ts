import type { FrameworkId, RouteHint } from '@uwqa/schemas';

const EXTENSION = /\.(?:tsx|ts|jsx|js|mdx|mjs|cjs)$/;
const DEFAULT_ROUTE_LIMIT = 500;

export function extractRouteHints(
  framework: FrameworkId,
  files: readonly string[],
  limit: number = DEFAULT_ROUTE_LIMIT,
): RouteHint[] {
  const hints: RouteHint[] = [];

  switch (framework) {
    case 'nextjs':
      collectNextAppRoutes(files, hints);
      collectNextPagesRoutes(files, hints);
      break;
    case 'sveltekit':
      collectSvelteKitRoutes(files, hints);
      break;
    case 'nuxt':
      collectNuxtRoutes(files, hints);
      break;
    case 'astro':
      collectAstroRoutes(files, hints);
      break;
    case 'static-html':
      collectHtmlRoutes(files, hints);
      break;
    default:
      break;
  }

  const seen = new Set<string>();
  const deduped = hints.filter((hint) => {
    const key = `${hint.kind}:${hint.path}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  deduped.sort((a, b) => a.path.localeCompare(b.path) || a.kind.localeCompare(b.kind));
  return deduped.slice(0, limit);
}

function segmentsToRoute(segments: readonly string[]): string {
  const cleaned = segments.filter(
    (segment) => segment.length > 0 && !/^\(.*\)$/.test(segment) && !segment.startsWith('@'),
  );
  if (cleaned.length === 0) return '/';

  const mapped = cleaned.map((segment) => {
    if (/^\[\[\.\.\..+\]\]$/.test(segment) || /^\[\.\.\..+\]$/.test(segment)) return '*';
    if (/^\[.+\]$/.test(segment)) return `:${segment.slice(1, -1)}`;
    return segment;
  });
  return `/${mapped.join('/')}`;
}

function pushHint(
  hints: RouteHint[],
  path: string,
  kind: RouteHint['kind'],
  file: string,
): void {
  hints.push({ path, kind, source: 'static-source', confidence: 'medium', file });
}

function collectNextAppRoutes(files: readonly string[], hints: RouteHint[]): void {
  for (const file of files) {
    if (!file.startsWith('app/') || !EXTENSION.test(file)) continue;
    const segments = file.split('/');
    const base = segments[segments.length - 1] ?? '';
    const dirSegments = segments.slice(1, -1);
    if (base.startsWith('page.')) {
      pushHint(hints, segmentsToRoute(dirSegments), 'page', file);
    } else if (base.startsWith('route.')) {
      pushHint(hints, segmentsToRoute(dirSegments), 'api', file);
    }
  }
}

function collectNextPagesRoutes(files: readonly string[], hints: RouteHint[]): void {
  for (const file of files) {
    if (!file.startsWith('pages/') || !EXTENSION.test(file)) continue;
    const segments = file.split('/').slice(1);
    const base = segments[segments.length - 1] ?? '';
    const stem = base.replace(EXTENSION, '');
    if (stem === '_app' || stem === '_document' || stem === '_error') continue;

    const routeSegments = stem === 'index' ? segments.slice(0, -1) : [...segments.slice(0, -1), stem];
    const isApi = routeSegments[0] === 'api';
    pushHint(hints, segmentsToRoute(routeSegments), isApi ? 'api' : 'page', file);
  }
}

function collectSvelteKitRoutes(files: readonly string[], hints: RouteHint[]): void {
  for (const file of files) {
    if (!file.startsWith('src/routes/')) continue;
    const relative = file.slice('src/routes/'.length);
    const segments = relative.split('/');
    const base = segments[segments.length - 1] ?? '';
    const dirSegments = segments.slice(0, -1);

    if (base === '+page.svelte') {
      pushHint(hints, segmentsToRoute(dirSegments), 'page', file);
    } else if (base === '+server.ts' || base === '+server.js') {
      pushHint(hints, segmentsToRoute(dirSegments), 'api', file);
    }
  }
}

function collectNuxtRoutes(files: readonly string[], hints: RouteHint[]): void {
  for (const file of files) {
    if (!file.startsWith('pages/') || !file.endsWith('.vue')) continue;
    const segments = file.split('/').slice(1);
    const stem = (segments[segments.length - 1] ?? '').replace(/\.vue$/, '');
    const routeSegments = stem === 'index' ? segments.slice(0, -1) : [...segments.slice(0, -1), stem];
    pushHint(hints, segmentsToRoute(routeSegments), 'page', file);
  }
}

function collectAstroRoutes(files: readonly string[], hints: RouteHint[]): void {
  for (const file of files) {
    if (!file.startsWith('src/pages/')) continue;
    if (!/\.(?:astro|md|mdx)$/.test(file)) continue;
    const segments = file.slice('src/pages/'.length).split('/');
    const stem = (segments[segments.length - 1] ?? '').replace(/\.(?:astro|md|mdx)$/, '');
    const routeSegments = stem === 'index' ? segments.slice(0, -1) : [...segments.slice(0, -1), stem];
    pushHint(hints, segmentsToRoute(routeSegments), 'page', file);
  }
}

function collectHtmlRoutes(files: readonly string[], hints: RouteHint[]): void {
  for (const file of files) {
    if (!/\.html?$/i.test(file)) continue;
    const segments = file.replace(/\.html?$/i, '').split('/');
    if (segments[segments.length - 1] === 'index') segments.pop();
    pushHint(hints, segments.length === 0 ? '/' : `/${segments.join('/')}`, 'page', file);
  }
}
