import { EventEmitter } from 'node:events';
import type { Logger } from 'pino';
import {
  CancelledError,
  TimeoutError,
  createRunId,
  runWithTimeout,
  toErrorMessage,
  truncateText,
} from '@uwqa/shared';

export interface StageContext {
  runId: string;
  signal: AbortSignal;
  logger: Logger | undefined;
}

export interface StageDefinition<I = unknown, O = unknown> {
  id: string;
  name: string;
  timeoutMs?: number;
  run(input: I, context: StageContext): Promise<O>;
}

export interface PipelineStage {
  id: string;
  name: string;
  timeoutMs?: number;
  run(input: unknown, context: StageContext): Promise<unknown>;
}

export function defineStage<I, O>(stage: StageDefinition<I, O>): PipelineStage {
  return stage as unknown as PipelineStage;
}

export type StageStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'skipped'
  | 'timed-out'
  | 'cancelled';

export interface StageRecord {
  id: string;
  name: string;
  status: StageStatus;
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  error?: string;
}

export type PipelineStatus = 'completed' | 'failed' | 'cancelled';

export interface PipelineResult {
  runId: string;
  status: PipelineStatus;
  stages: StageRecord[];
  output: unknown;
  error: string | undefined;
}

export interface PipelineOptions {
  runId?: string;
  signal?: AbortSignal;
  logger?: Logger;
}

const MAX_STAGE_ERROR_CHARS = 1_000;

function isAborted(signal: AbortSignal | undefined): boolean {
  return signal !== undefined && signal.aborted;
}

export class Pipeline extends EventEmitter {
  private readonly stages: readonly PipelineStage[];

  constructor(stages: readonly PipelineStage[]) {
    super();
    this.stages = stages;
  }

  async run(input: unknown, options: PipelineOptions = {}): Promise<PipelineResult> {
    const runId = options.runId ?? createRunId();
    const externalSignal = options.signal;
    const logger = options.logger;

    const records: StageRecord[] = this.stages.map((stage) => ({
      id: stage.id,
      name: stage.name,
      status: 'pending',
    }));

    let output: unknown = input;
    let status: PipelineStatus = 'completed';
    let pipelineError: string | undefined;

    for (let index = 0; index < this.stages.length; index += 1) {
      const stage = this.stages[index];
      const record = records[index];
      if (stage === undefined || record === undefined) break;

      if (externalSignal?.aborted === true) {
        record.status = 'cancelled';
        pipelineError = toErrorMessage(externalSignal.reason ?? new CancelledError());
        this.markRemainingSkipped(records, index + 1);
        status = 'cancelled';
        break;
      }

      record.status = 'running';
      record.startedAt = new Date().toISOString();
      this.emit('stage:start', record);
      logger?.debug({ runId, stage: stage.id }, 'stage started');

      const startedAt = performance.now();
      try {
        output = await runWithTimeout(
          (signal) => stage.run(output, { runId, signal, logger }),
          { timeoutMs: stage.timeoutMs, signal: externalSignal, label: stage.name },
        );
        record.status = 'completed';
        record.durationMs = Math.round(performance.now() - startedAt);
        record.finishedAt = new Date().toISOString();
        logger?.debug({ runId, stage: stage.id, durationMs: record.durationMs }, 'stage completed');
        this.emit('stage:end', record);
      } catch (error) {
        record.durationMs = Math.round(performance.now() - startedAt);
        record.finishedAt = new Date().toISOString();
        record.error = truncateText(toErrorMessage(error), MAX_STAGE_ERROR_CHARS);

        if (error instanceof TimeoutError) {
          record.status = 'timed-out';
          status = 'failed';
        } else if (error instanceof CancelledError || isAborted(externalSignal)) {
          record.status = 'cancelled';
          status = 'cancelled';
        } else {
          record.status = 'failed';
          status = 'failed';
        }

        pipelineError = record.error;
        this.markRemainingSkipped(records, index + 1);
        logger?.error({ runId, stage: stage.id, error: record.error }, 'stage failed');
        this.emit('stage:end', record);
        break;
      }
    }

    this.emit('pipeline:end', { runId, status });
    return { runId, status, stages: records, output, error: pipelineError };
  }

  private markRemainingSkipped(records: readonly StageRecord[], fromIndex: number): void {
    for (let index = fromIndex; index < records.length; index += 1) {
      const record = records[index];
      if (record !== undefined) record.status = 'skipped';
    }
  }
}
