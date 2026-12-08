import { z } from 'zod';

export const EVIDENCE_KINDS = [
  'screenshot',
  'trace',
  'console-log',
  'network-log',
  'audit-json',
  'html',
  'json',
  'text',
  'video',
] as const;

export const evidenceKindSchema = z.enum(EVIDENCE_KINDS);

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/, 'must be a lowercase hex SHA-256 digest');

export const evidenceRefSchema = z.strictObject({
  id: z.string().min(1).max(64),
  kind: evidenceKindSchema,
  path: z.string().min(1).max(2048),
  description: z.string().min(1).max(512).optional(),
  sha256: sha256Schema.optional(),
  sizeBytes: z.number().int().nonnegative().optional(),
  createdAt: z.iso.datetime(),
});

export type EvidenceKind = z.infer<typeof evidenceKindSchema>;
export type EvidenceRef = z.infer<typeof evidenceRefSchema>;
