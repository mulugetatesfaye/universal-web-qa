import { z } from 'zod';
import { findingSchema, findingStatusSchema } from './findings.js';

export const FINDING_HISTORY_ACTIONS = ['detected', 'status-change', 'reopened'] as const;
export const FINDING_ACTORS = ['system', 'user'] as const;

export const findingHistoryEntrySchema = z.strictObject({
  at: z.iso.datetime(),
  action: z.enum(FINDING_HISTORY_ACTIONS),
  from: findingStatusSchema.optional(),
  to: findingStatusSchema,
  actor: z.enum(FINDING_ACTORS),
  runId: z.string().min(1).max(64).optional(),
  note: z.string().min(1).max(2_000).optional(),
});

export const findingRecordSchema = z.strictObject({
  finding: findingSchema,
  firstSeenAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime(),
  lastRunId: z.string().min(1).max(64).optional(),
  occurrences: z.number().int().min(1).max(1_000_000_000),
  history: z.array(findingHistoryEntrySchema).min(1).max(100),
});

export const findingStoreSchema = z.strictObject({
  schemaVersion: z.literal(1),
  updatedAt: z.iso.datetime(),
  findings: z.array(findingRecordSchema).max(10_000),
});

export type FindingHistoryAction = z.infer<typeof findingHistoryEntrySchema>['action'];
export type FindingActor = z.infer<typeof findingHistoryEntrySchema>['actor'];
export type FindingHistoryEntry = z.infer<typeof findingHistoryEntrySchema>;
export type FindingRecord = z.infer<typeof findingRecordSchema>;
export type FindingStore = z.infer<typeof findingStoreSchema>;
