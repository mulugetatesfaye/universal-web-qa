# Project discovery

Detection is framework-independent and read-only. Unknown projects must never cause failure; they produce a generic profile with warnings.

## Scan behavior

- Breadth-first directory walk, deterministic ordering.
- Symlinks are never followed.
- Ignored directories: `node_modules`, VCS metadata, build outputs (`dist`, `build`, `.next`, `.nuxt`, `.svelte-kit`, `.astro`), caches, virtualenvs, `vendor`, `target`.
- Limits: 5,000 files, depth 12 by default. When a limit is hit, `warnings` says the scan was truncated.

## Framework rules (first match wins)

| Framework | Evidence |
| --- | --- |
| Next.js | dependency `next` and/or `next.config.*` |
| Nuxt | dependency `nuxt` and/or `nuxt.config.*` |
| SvelteKit | dependency `@sveltejs/kit` and/or `svelte.config.*` |
| Angular | dependency `@angular/core` and/or `angular.json` |
| Astro | dependency `astro` and/or `astro.config.*` |
| Svelte / Vue / React | matching dependency |
| Vite | dependency `vite` and/or `vite.config.*` |
| WordPress | `wp-config.php` or `wp-content/` |
| Laravel | `artisan` + `composer.json` |
| Django | `manage.py` |
| Static HTML | root `index.html` |
| Unknown | none of the above (generic fallback) |

Confidence is `confirmed` when both a dependency and its config file are present, `high` for one strong signal, `medium` for file heuristics, `low` for the unknown fallback.

## Route hints

Static source inspection only. Output is explicitly marked `routeInventoryComplete: false`.

| Framework | Sources |
| --- | --- |
| Next.js | `app/**/page.*`, `app/**/route.*` (API), `pages/**` (incl. `pages/api/**`) |
| SvelteKit | `src/routes/**/+page.svelte`, `+server.*` (API) |
| Nuxt | `pages/**/*.vue` |
| Astro | `src/pages/**/*.{astro,md,mdx}` |
| Static HTML | `**/*.html` (trailing `index.html` collapses) |

Conventions: route groups `(group)` are removed, `[param]` becomes `:param`, catch-all segments become `*`.

These hints do not represent dynamic routes, middleware rewrites, client-side-only routes, or authentication-gated pages. Never report the inventory as complete.

## Environment variables

- Names are collected from `.env.example`, `.env.sample`, `.env.template`, `env.example`, plus `process.env.X` / `import.meta.env.X` usages in source (bounded: 300 files, 256 KiB each).
- Real `.env` files are never opened.
- Only names are stored. Values are never read into the profile, logged, or reported.

## Other metadata

- Scripts: from `package.json`.
- Package manager: `packageManager` field, else lockfiles (pnpm, yarn, npm, bun, composer, poetry, uv).
- API specs: `openapi.*` / `swagger.*` / `api-spec.*` files.
- CI: `.github/workflows/*.yml`, `.gitlab-ci.yml`, `Jenkinsfile`, Azure/Bitbucket pipelines.
- Tests: dependency and config detection (vitest, jest, Playwright, cypress, mocha), plus test file paths.
- Auth/data references: well-known dependencies plus conventional paths (e.g., `src/auth/`, `middleware.ts`, `prisma/schema.prisma`).
