import { describe, expect, it } from 'vitest';
import { Pipeline, defineStage } from '@uwqa/core';
import { sleep } from '@uwqa/shared';

describe('Pipeline', () => {
  it('runs stages in order and passes outputs along', async () => {
    const order: string[] = [];
    const pipeline = new Pipeline([
      defineStage({
        id: 'first',
        name: 'First',
        async run() {
          order.push('first');
          return { value: 1 };
        },
      }),
      defineStage({
        id: 'second',
        name: 'Second',
        async run(input) {
          order.push('second');
          return { value: (input as { value: number }).value + 1 };
        },
      }),
    ]);

    const started: string[] = [];
    pipeline.on('stage:start', (record: { id: string }) => started.push(record.id));

    const result = await pipeline.run({ seed: true }, { runId: 'run_test' });

    expect(order).toEqual(['first', 'second']);
    expect(started).toEqual(['first', 'second']);
    expect(result.status).toBe('completed');
    expect(result.runId).toBe('run_test');
    expect(result.output).toEqual({ value: 2 });
    expect(result.stages.map((stage) => stage.status)).toEqual(['completed', 'completed']);
    expect(result.stages[0]?.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('stops on failure and marks remaining stages as skipped', async () => {
    const pipeline = new Pipeline([
      defineStage({ id: 'ok', name: 'Ok', run: async () => 'ok' }),
      defineStage({
        id: 'boom',
        name: 'Boom',
        run: async () => {
          throw new Error('stage exploded');
        },
      }),
      defineStage({ id: 'never', name: 'Never', run: async () => 'never' }),
    ]);

    const result = await pipeline.run('input');

    expect(result.status).toBe('failed');
    expect(result.error).toBe('stage exploded');
    expect(result.stages.map((stage) => stage.status)).toEqual(['completed', 'failed', 'skipped']);
  });

  it('enforces per-stage timeouts', async () => {
    const pipeline = new Pipeline([
      defineStage({
        id: 'slow',
        name: 'Slow stage',
        timeoutMs: 20,
        run: (_input, context) => sleep(200, context.signal),
      }),
      defineStage({ id: 'after', name: 'After', run: async () => 'after' }),
    ]);

    const result = await pipeline.run(undefined);

    expect(result.status).toBe('failed');
    expect(result.stages[0]?.status).toBe('timed-out');
    expect(result.stages[1]?.status).toBe('skipped');
  });

  it('honours external cancellation', async () => {
    const controller = new AbortController();
    const pipeline = new Pipeline([
      defineStage({
        id: 'slow',
        name: 'Slow stage',
        run: (_input, context) => sleep(500, context.signal),
      }),
      defineStage({ id: 'after', name: 'After', run: async () => 'after' }),
    ]);

    const pending = pipeline.run(undefined, { signal: controller.signal });
    setTimeout(() => controller.abort(), 10);

    const result = await pending;
    expect(result.status).toBe('cancelled');
    expect(result.stages[0]?.status).toBe('cancelled');
    expect(result.stages[1]?.status).toBe('skipped');
  });

  it('returns the input unchanged when there are no stages', async () => {
    const result = await new Pipeline([]).run({ hello: 'world' });
    expect(result.status).toBe('completed');
    expect(result.output).toEqual({ hello: 'world' });
  });
});
