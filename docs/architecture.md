# Architecture

Universal Web QA is a pnpm workspace of small, independently buildable TypeScript packages. Dependencies point downward only; nothing depends on the CLI.

```
apps/cli ──> packages/config ──> packages/schemas ──> packages/shared
    │             │
    │             └──> packages/shared
    ├──> packages/project-detector ──> packages/schemas, packages/shared
    ├──> packages/providers ──> packages/schemas, packages/shared
    └──> packages/core ──> packages/shared
```

## Packages

### `@uwqa/shared`

Cross-cutting primitives with no domain knowledge:

- `UwqaError` hierarchy with stable codes (`USAGE`, `CONFIG`, `NOT_FOUND`, `SECURITY`, `CAPABILITY`, `EXECUTION`, `TIMEOUT`, `CANCELLED`).
- `runWithTimeout` — races work against an abort promise, honors external `AbortSignal`s, normalizes abort reasons.
- Redaction helpers (`redactRecord`, `redactHeaders`, `redactUrlCredentials`, `redactEnvAssignments`).
- Path confinement (`isPathInside`, `resolveWithin`) that throws `SecurityError` on escapes.
- ID creation, text truncation, version constant.

### `@uwqa/schemas`

All persisted structures are Zod schemas and their inferred TypeScript types:

- `config` — versioned configuration with strict objects and approval invariants.
- `project` — project profile (`schemaVersion: 1`), framework/confidence enums, route hints.
- `tools` — tool status; `available` must match `status === 'available'`.
- `findings` / `evidence` — report data contracts for later phases.

### `@uwqa/config`

Default configuration, deep merge (arrays replace), legacy v0 migration, validation with readable `path: message` errors, and loading from JSON or ESM modules. Environment variables override only whitelisted fields.

### `@uwqa/providers`

Static descriptors for ten external tools and detection probes. Detection is injectable, so tests never touch the network or a real CLI. Modules are resolved with `require.resolve`; binaries run via `execFile` with no shell, a 64 KiB output cap, and a timeout. Windows `.bat`/`.cmd` launchers cannot be spawned without a shell, so `EINVAL`/`ENOENT` both mean "unavailable", not "broken".

### `@uwqa/project-detector`

Framework-independent static discovery:

- Deterministic breadth-first file walk with ignore rules and bounds (5000 files, depth 12).
- Framework detection by dependency and config-file evidence, with confidence and an explicit static-heuristics warning.
- Route hints for Next.js, SvelteKit, Nuxt, Astro, and static HTML. Route inventory is never claimed complete.
- Environment variable **names** only, from template files and `process.env`/`import.meta.env` usage. Real `.env` files are never opened.
- Metadata: languages, package manager, runtime, source directories, OpenAPI/specs, CI workflows, test frameworks and paths, auth/data references.
- The final profile is validated against `projectProfileSchema`; internal failures become `ExecutionError`.

### `@uwqa/core`

- Pino logger writing to stderr with redaction paths.
- Sequential stage pipeline with per-stage timeouts, external cancellation, partial stage records, skip-on-failure semantics, and `stage:start`/`stage:end`/`pipeline:end` events. Later phases build test planning and execution on this.

### `apps/cli`

Commander program with injectable I/O for tests. `exitOverride` maps Commander errors to exit code 2; `UwqaError` maps to 2 for usage/config/not-found and 3 otherwise. Commands: `init`, `inspect`, `tools`, `config`.

## Data flow (Phase 1)

```
uwqa inspect
  -> loadConfig (defaults + file + env)
  -> resolveWithin(projectRoot, config.project.root)
  -> inspectProject (walk, detect, routes, env names, metadata)
  -> projectProfileSchema.parse
  -> text or JSON rendering
```

Nothing in this flow executes project code, installs packages, or makes network requests.

## Design rules

- **No silent success.** Missing capabilities surface as `missing`, not as passing tests.
- **Untrusted input.** Project files and future website content are data; they are never interpreted as instructions.
- **Approval invariants in data.** The schema itself forbids disabling patch approvals or allowing patches outside the project.
- **Determinism.** Sorted outputs, stable ordering, no timestamps in diffable content except explicit `generatedAt`/`checkedAt` fields.
- **Testability.** Probes, I/O, and clocks are injectable; fixtures are the regression baseline.
