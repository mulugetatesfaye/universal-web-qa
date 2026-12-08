import { z } from 'zod';

export const TOOL_CATEGORIES = [
  'browser',
  'test-runner',
  'accessibility',
  'performance',
  'security',
  'load',
  'html-validation',
  'component',
  'other',
] as const;

export const toolCategorySchema = z.enum(TOOL_CATEGORIES);
export const toolStatusValueSchema = z.enum(['available', 'missing', 'error']);
export const installMethodSchema = z.enum(['dependency', 'global', 'binary', 'unknown']);

export const toolStatusSchema = z
  .strictObject({
    id: z.string().min(1).max(64),
    name: z.string().min(1).max(128),
    category: toolCategorySchema,
    status: toolStatusValueSchema,
    available: z.boolean(),
    version: z.string().min(1).max(64).optional(),
    installMethod: installMethodSchema,
    capabilities: z.array(z.string().min(1).max(128)).max(64),
    platforms: z.array(z.string().min(1).max(32)).max(8),
    license: z.string().min(1).max(64).optional(),
    error: z.string().min(1).max(500).optional(),
    checkedAt: z.iso.datetime(),
  })
  .refine((value) => value.available === (value.status === 'available'), {
    message: 'available must be true if and only if status is "available"',
    path: ['available'],
  });

export type ToolCategory = z.infer<typeof toolCategorySchema>;
export type ToolStatusValue = z.infer<typeof toolStatusValueSchema>;
export type InstallMethod = z.infer<typeof installMethodSchema>;
export type ToolStatus = z.infer<typeof toolStatusSchema>;
