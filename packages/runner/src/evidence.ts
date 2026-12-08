import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { EvidenceKind, EvidenceRef } from '@uwqa/schemas';
import { toPosixRelative, truncateText } from '@uwqa/shared';

const MAX_DESCRIPTION_CHARS = 512;

export function evidenceSlug(url: string): string {
  return createHash('sha256').update(url).digest('hex').slice(0, 16);
}

export interface WriteEvidenceOptions {
  evidenceDir: string;
  projectRoot: string;
  fileName: string;
  contents: string | Uint8Array;
  kind: EvidenceKind;
  description: string;
  now: () => Date;
}

export async function writeEvidence(options: WriteEvidenceOptions): Promise<EvidenceRef> {
  const buffer =
    typeof options.contents === 'string' ? Buffer.from(options.contents, 'utf8') : Buffer.from(options.contents);
  const filePath = path.join(options.evidenceDir, options.fileName);
  await writeFile(filePath, buffer);

  const relativePath = toPosixRelative(options.projectRoot, filePath);
  const digest = createHash('sha256').update(buffer).digest('hex');
  const id = `evd_${createHash('sha256').update(`${relativePath}\n${options.kind}`).digest('hex').slice(0, 16)}`;

  return {
    id,
    kind: options.kind,
    path: relativePath,
    description: truncateText(options.description, MAX_DESCRIPTION_CHARS),
    sha256: digest,
    sizeBytes: buffer.byteLength,
    createdAt: options.now().toISOString(),
  };
}
