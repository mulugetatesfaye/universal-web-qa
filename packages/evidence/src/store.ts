import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  evidenceIndexSchema,
  evidenceRefSchema,
  type EvidenceIndex,
  type EvidenceKind,
  type EvidenceRef,
} from '@uwqa/schemas';
import {
  ExecutionError,
  SecurityError,
  toPosixRelative,
  resolveWithin,
  truncateText,
  UsageError,
} from '@uwqa/shared';

const MAX_DESCRIPTION_CHARS = 512;
const EXTENSION_PATTERN = /^[a-z0-9]{1,16}$/;

export interface EvidenceStoreOptions {
  projectRoot: string;
  evidenceDir: string;
}

export interface WriteEvidenceInput {
  contents: string | Uint8Array;
  kind: EvidenceKind;
  extension: string;
  description: string;
  now?: () => Date;
}

export interface WriteEvidenceIndexInput {
  runId: string;
  entries: readonly EvidenceRef[];
  now?: () => Date;
}

export interface WrittenEvidenceIndex {
  indexPath: string;
  index: EvidenceIndex;
}

function sha256(contents: Buffer): string {
  return createHash('sha256').update(contents).digest('hex');
}

export class EvidenceStore {
  readonly projectRoot: string;
  readonly evidenceDir: string;

  constructor(options: EvidenceStoreOptions) {
    this.projectRoot = path.resolve(options.projectRoot);
    this.evidenceDir = resolveWithin(this.projectRoot, options.evidenceDir);
  }

  async write(input: WriteEvidenceInput): Promise<EvidenceRef> {
    if (!EXTENSION_PATTERN.test(input.extension)) {
      throw new UsageError('Evidence extension must be 1-16 lowercase alphanumeric characters');
    }

    const contents = typeof input.contents === 'string' ? Buffer.from(input.contents, 'utf8') : Buffer.from(input.contents);
    const digest = sha256(contents);
    const fileName = `${digest}.${input.extension}`;
    const filePath = resolveWithin(this.projectRoot, path.join(this.evidenceDir, fileName));

    await mkdir(this.evidenceDir, { recursive: true });
    await writeFile(filePath, contents);

    const now = input.now ?? (() => new Date());
    const id = `evd_${createHash('sha256').update(`${input.kind}\n${digest}`).digest('hex').slice(0, 16)}`;
    return evidenceRefSchema.parse({
      id,
      kind: input.kind,
      path: toPosixRelative(this.projectRoot, filePath),
      description: truncateText(input.description, MAX_DESCRIPTION_CHARS),
      sha256: digest,
      sizeBytes: contents.byteLength,
      createdAt: now().toISOString(),
    });
  }

  async writeIndex(input: WriteEvidenceIndexInput): Promise<WrittenEvidenceIndex> {
    const now = input.now ?? (() => new Date());
    const candidate = {
      schemaVersion: 1 as const,
      runId: input.runId,
      generatedAt: now().toISOString(),
      entries: [...input.entries],
    };
    const parsed = evidenceIndexSchema.safeParse(candidate);
    if (!parsed.success) {
      throw new ExecutionError('Internal error: the evidence index is invalid', { cause: parsed.error });
    }

    const indexPath = resolveWithin(this.projectRoot, path.join(this.evidenceDir, 'index.json'));
    await mkdir(this.evidenceDir, { recursive: true });
    await writeFile(indexPath, `${JSON.stringify(parsed.data, null, 2)}\n`, 'utf8');
    return { indexPath, index: parsed.data };
  }
}

export type EvidenceIntegrityStatus =
  | 'verified'
  | 'no-hash'
  | 'missing'
  | 'unreadable'
  | 'hash-mismatch'
  | 'size-mismatch'
  | 'unsafe-path';

export interface EvidenceVerificationEntry {
  id: string;
  path: string;
  status: EvidenceIntegrityStatus;
}

export interface EvidenceVerification {
  checked: number;
  verified: number;
  entries: EvidenceVerificationEntry[];
}

export async function verifyEvidence(
  projectRoot: string,
  refs: readonly EvidenceRef[],
): Promise<EvidenceVerification> {
  const entries: EvidenceVerificationEntry[] = [];
  let verified = 0;

  for (const ref of refs) {
    let status: EvidenceIntegrityStatus = 'unsafe-path';
    let filePath: string | undefined;
    try {
      filePath = resolveWithin(projectRoot, ref.path);
    } catch (error) {
      if (!(error instanceof SecurityError)) throw error;
      status = 'unsafe-path';
    }

    if (filePath === undefined) {
      entries.push({ id: ref.id, path: ref.path, status });
      continue;
    }

    let contents: Buffer;
    try {
      contents = await readFile(filePath);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      status = code === 'ENOENT' ? 'missing' : 'unreadable';
      entries.push({ id: ref.id, path: ref.path, status });
      continue;
    }

    if (ref.sha256 === undefined) {
      status = 'no-hash';
    } else if (sha256(contents) !== ref.sha256) {
      status = 'hash-mismatch';
    } else if (ref.sizeBytes !== undefined && contents.byteLength !== ref.sizeBytes) {
      status = 'size-mismatch';
    } else {
      status = 'verified';
      verified += 1;
    }

    entries.push({ id: ref.id, path: ref.path, status });
  }

  return { checked: refs.length, verified, entries };
}
