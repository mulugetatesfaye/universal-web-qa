import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { viewportSchema, type Viewport } from '@uwqa/schemas';
import { ExecutionError, resolveWithin, toErrorMessage, toPosixRelative } from '@uwqa/shared';

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/);
const httpUrlSchema = z.url().refine((value) => {
  try {
    const protocol = new URL(value).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}, { message: 'must be an http(s) URL' });

export const visualBaselineEntrySchema = z.strictObject({
  key: sha256Schema,
  url: httpUrlSchema,
  viewport: viewportSchema,
  browser: z.string().min(1).max(64),
  sha256: sha256Schema,
  sizeBytes: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
});

export const visualBaselineManifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  updatedAt: z.iso.datetime(),
  entries: z.array(visualBaselineEntrySchema).max(10_000),
});

export type VisualBaselineEntry = z.infer<typeof visualBaselineEntrySchema>;
export type VisualBaselineManifest = z.infer<typeof visualBaselineManifestSchema>;

export interface VisualCaptureIdentity {
  url: string;
  viewport: Viewport;
  browser: string;
}

export interface VisualBaselineWrite extends VisualCaptureIdentity {
  contents: Uint8Array;
  sha256?: string;
}

export interface LoadedVisualBaseline {
  entry: VisualBaselineEntry;
  contents: Uint8Array;
  path: string;
}

export function sha256Bytes(contents: Uint8Array): string {
  return createHash('sha256').update(Buffer.from(contents)).digest('hex');
}

export function visualBaselineKey(capture: VisualCaptureIdentity): string {
  return createHash('sha256')
    .update(
      `${capture.browser}\n${capture.viewport.label}\n${capture.viewport.width}x${capture.viewport.height}\n${capture.url}`,
    )
    .digest('hex');
}

export function visualBaselineDirectory(projectRoot: string, baselineDir: string): string {
  return resolveWithin(projectRoot, baselineDir);
}

function manifestPath(directory: string): string {
  return resolveWithin(directory, 'manifest.json');
}

function imagePath(directory: string, key: string): string {
  return resolveWithin(directory, path.join('images', `${key}.png`));
}

function emptyManifest(now: Date): VisualBaselineManifest {
  return { schemaVersion: 1, updatedAt: now.toISOString(), entries: [] };
}

export async function loadVisualBaselineManifest(
  projectRoot: string,
  baselineDir: string,
  now: Date = new Date(),
): Promise<VisualBaselineManifest> {
  const directory = visualBaselineDirectory(projectRoot, baselineDir);
  let raw: string;
  try {
    raw = await readFile(manifestPath(directory), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyManifest(now);
    throw new ExecutionError(`Unable to read visual baseline manifest: ${toErrorMessage(error)}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch (error) {
    throw new ExecutionError(`Visual baseline manifest is not valid JSON: ${toErrorMessage(error)}`);
  }
  const validated = visualBaselineManifestSchema.safeParse(parsed);
  if (!validated.success) {
    throw new ExecutionError('Visual baseline manifest is invalid', { cause: validated.error });
  }
  return validated.data;
}

export async function loadVisualBaseline(
  projectRoot: string,
  baselineDir: string,
  capture: VisualCaptureIdentity,
): Promise<LoadedVisualBaseline | undefined> {
  const key = visualBaselineKey(capture);
  const manifest = await loadVisualBaselineManifest(projectRoot, baselineDir);
  const entry = manifest.entries.find((candidate) => candidate.key === key);
  if (entry === undefined) return undefined;

  const directory = visualBaselineDirectory(projectRoot, baselineDir);
  const filePath = imagePath(directory, key);
  let contents: Buffer;
  try {
    contents = await readFile(filePath);
  } catch (error) {
    throw new ExecutionError(`Visual baseline file is missing or unreadable: ${toErrorMessage(error)}`, {
      cause: error,
    });
  }
  if (sha256Bytes(contents) !== entry.sha256 || contents.byteLength !== entry.sizeBytes) {
    throw new ExecutionError('Visual baseline file does not match its manifest hash');
  }
  return { entry, contents, path: filePath };
}

async function atomicWrite(filePath: string, contents: Uint8Array | string): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`,
  );
  try {
    await writeFile(tempPath, contents);
    await rename(tempPath, filePath);
  } catch (error) {
    await unlink(tempPath).catch(() => undefined);
    throw error;
  }
}

export interface WriteVisualBaselinesOptions {
  projectRoot: string;
  baselineDir: string;
  inputs: readonly VisualBaselineWrite[];
  now?: () => Date;
}

export interface WrittenVisualBaselines {
  directory: string;
  manifest: VisualBaselineManifest;
  entries: VisualBaselineEntry[];
}

export async function writeVisualBaselines(
  options: WriteVisualBaselinesOptions,
): Promise<WrittenVisualBaselines> {
  if (options.inputs.length === 0) {
    throw new ExecutionError('No visual baseline captures were supplied for approval');
  }
  const now = options.now ?? (() => new Date());
  const directory = visualBaselineDirectory(options.projectRoot, options.baselineDir);
  const manifest = await loadVisualBaselineManifest(options.projectRoot, options.baselineDir, now());
  const entries = new Map(manifest.entries.map((entry) => [entry.key, entry]));
  const written: VisualBaselineEntry[] = [];

  for (const input of options.inputs) {
    const digest = sha256Bytes(input.contents);
    if (input.sha256 !== undefined && input.sha256 !== digest) {
      throw new ExecutionError(`Visual baseline input for ${input.url} does not match its recorded SHA-256`);
    }
    const key = visualBaselineKey(input);
    const entry: VisualBaselineEntry = {
      key,
      url: input.url,
      viewport: input.viewport,
      browser: input.browser,
      sha256: digest,
      sizeBytes: input.contents.byteLength,
      createdAt: now().toISOString(),
    };
    await atomicWrite(imagePath(directory, key), input.contents);
    entries.set(key, entry);
    written.push(entry);
  }

  const updated: VisualBaselineManifest = {
    schemaVersion: 1,
    updatedAt: now().toISOString(),
    entries: [...entries.values()].sort((left, right) => left.key.localeCompare(right.key)),
  };
  const validated = visualBaselineManifestSchema.safeParse(updated);
  if (!validated.success) {
    throw new ExecutionError('Internal error: the visual baseline manifest is invalid', {
      cause: validated.error,
    });
  }
  await atomicWrite(manifestPath(directory), `${JSON.stringify(validated.data, null, 2)}\n`);

  return {
    directory,
    manifest: validated.data,
    entries: written,
  };
}

export function visualBaselineDisplayPath(projectRoot: string, directory: string): string {
  return toPosixRelative(projectRoot, directory);
}

export function visualBaselinePathForDisplay(projectRoot: string, filePath: string): string {
  return toPosixRelative(projectRoot, filePath);
}
