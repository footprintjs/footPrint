import { describe, expect, it, vi } from 'vitest';

import { ScopeFacade } from '../../../src/advanced.js';
import type { AttemptContext, CallOptions, FlowAttemptEvent, RetryLoopState, RetryPolicy } from '../../../src/index.js';
import { flowChart, FlowChartExecutor } from '../../../src/index.js';

const lostReply = () => {
  throw new Error('No reply');
};
const config = () => ({
  touches: 'payments',
  idempotencyKey: vi.fn(() => 'operation-1'),
  retry: { attempts: 2 },
  attempt: vi.fn(lostReply),
  reconcile: vi.fn(() => 'applied' as const),
});

const savedPass = (): RetryLoopState => ({
  id: 'charge',
  series: 'charge#1',
  attempt: 2,
  of: 2,
  idempotencyKey: 'saved-key',
  effect: 'none',
  reconciled: true,
  delayMs: 0,
  retryOn: true,
  terminal: false,
  outcome: 'failed',
  error: { name: 'Error', message: 'Earlier failure' },
});

describe('retry loop pass boundaries', () => {
  it.each(['sleep', 'pause'] as const)(
    'keeps the failed call in history and starts a clean pass after %s',
    async (wait) => {
      const options = config();
      const observed: FlowAttemptEvent['record'][] = [];
      const keys: (string | undefined)[] = [];
      const starts: (string | undefined)[] = [];
      const chart = flowChart<{ charge?: RetryLoopState }>('Start', () => undefined, 'start')
        .addRetryLoop('charge', {
          ...options,
          wait,
          attempt: (scope, context) => {
            starts.push(scope.charge?.error?.name);
            keys.push(context.idempotencyKey);
            if (context.retryLoop.attempt === 1) return lostReply();
            return 'paid';
          },
          reconcile: () => 'none',
        })
        .build();
      const start = () => {
        const executor = new FlowChartExecutor(chart);
        executor.attachFlowRecorder({
          id: 'physical-calls',
          onAttempt: ({ record }) => {
            if (record.retryLoop?.phase === 'attempt') observed.push(record);
          },
        });
        return executor;
      };
      let run = start();
      await run.run();
      if (wait === 'pause') {
        expect(run.getSnapshot().sharedState.charge).toMatchObject({
          attempt: 1,
          error: { name: 'UnknownEffectError' },
          reconciled: true,
          terminal: false,
        });
        const checkpoint = run.getCheckpoint();
        if (!checkpoint) throw new Error('Expected a checkpoint for the paused retry');
        run = start();
        await run.resume(structuredClone(checkpoint), undefined);
      }
      const { sharedState, commitLog } = run.getSnapshot();
      const state = sharedState.charge;
      const next = commitLog.filter((entry) => entry.stageId === 'charge-retry').at(-1)?.overwrite?.charge;
      expect(next).toMatchObject({ attempt: 2, reconciled: false, terminal: false });
      expect(next).not.toHaveProperty('error');
      expect(next).not.toHaveProperty('outcome');
      expect(options.idempotencyKey).toHaveBeenCalledOnce();
      expect(keys).toEqual(['operation-1', 'operation-1']);
      expect(observed.map(({ retryLoop, outcome }) => [retryLoop?.attempt, outcome])).toEqual([
        [1, 'failed'],
        [2, 'ok'],
      ]);
      expect(observed[0].retryLoop?.series).toBe(observed[1].retryLoop?.series);
      expect(state).toMatchObject({
        attempt: 2,
        value: 'paid',
        effect: 'applied',
        outcome: 'ok',
        reconciled: false,
        terminal: true,
        decision: { retryLoop: { next: 'done' } },
      });
      expect(state).not.toHaveProperty('error');
      expect(starts).toEqual([undefined, undefined]);
    },
  );

  it.each([
    ['non-numeric wait', { resumeAt: '0' }],
    ['unrecognized effect', { effect: 'success' }],
    ['missing error details', { error: null }],
  ] as const)('rejects a saved pass with %s before sending anything', async (_, patch) => {
    const options = config();
    const chart = flowChart<{ charge?: unknown }>(
      'Restore',
      (scope) => {
        scope.charge = { ...savedPass(), ...patch };
      },
      'restore',
    )
      .addRetryLoop('charge', options)
      .build();
    await expect(new FlowChartExecutor(chart).run()).rejects.toThrow(/addRetryLoop: invalid restored/);
    expect(options.attempt).not.toHaveBeenCalled();
    expect(options.reconcile).not.toHaveBeenCalled();
  });

  it('resumes a previously saved pass with its original key and without the preceding error', async () => {
    const options = config();
    const saved = savedPass();
    const chart = flowChart<{ charge?: RetryLoopState }>(
      'Restore',
      (scope) => {
        scope.charge = saved;
      },
      'restore',
    )
      .addRetryLoop('charge', { ...options, attempt: (_scope, context) => context.idempotencyKey })
      .build();
    const run = new FlowChartExecutor(chart);
    await run.run();
    expect(options.idempotencyKey).not.toHaveBeenCalled();
    const state = run.getSnapshot().sharedState.charge;
    expect(state).toMatchObject({ series: saved.series, attempt: 2, outcome: 'ok', value: 'saved-key' });
    expect(state).not.toHaveProperty('error');
  });
});

describe('retry loop reconciliation evidence', () => {
  it('runs the longest admissible reconciliation target and keeps the original physical failure', async () => {
    const options = { ...config(), touches: 'a'.repeat(118) };
    const chart = flowChart('Start', () => undefined, 'start')
      .addRetryLoop('charge', options)
      .build();
    const executor = new FlowChartExecutor(chart);
    await executor.run();
    expect(options.attempt).toHaveBeenCalledOnce();
    expect(options.reconcile).toHaveBeenCalledOnce();
    expect(executor.getSnapshot().sharedState.charge).toMatchObject({
      attempt: 1,
      outcome: 'failed',
      error: { name: 'UnknownEffectError' },
      effect: 'applied',
      reconciled: true,
      decision: { retryLoop: { next: 'done', reconciled: true } },
    });
  });

  it.each([119, 128])('refuses length %i before registering stages or dispatching the operation', (length) => {
    const options = { ...config(), touches: 'a'.repeat(length) };
    const builder = flowChart('Start', () => undefined, 'start');
    expect(() => builder.addRetryLoop('charge', options)).toThrow(
      /^addRetryLoop: touches including \.reconcile must be at most 128 characters — it is a name from code, never a value$/,
    );
    expect(options.idempotencyKey).not.toHaveBeenCalled();
    expect(options.attempt).not.toHaveBeenCalled();
    expect(options.reconcile).not.toHaveBeenCalled();
    expect(() => builder.addRetryLoop('charge', config()).build()).not.toThrow();
  });

  it('leaves reconciliation unclaimed if the host refuses the lookup before its callback', async () => {
    class LimitedScope extends ScopeFacade {
      override call<T>(
        target: string,
        fn: (context: AttemptContext) => T | Promise<T>,
        policy?: RetryPolicy,
        options?: CallOptions,
      ): Promise<T> {
        if (target === 'payments.reconcile') throw new Error('Lookup unavailable');
        return super.call(target, fn, policy, options);
      }
    }

    const options = config();
    const chart = flowChart<unknown, LimitedScope>('Start', () => undefined, 'start')
      .addRetryLoop('charge', { ...options, onStop: 'continue' })
      .build();
    const executor = new FlowChartExecutor(chart, {
      scopeFactory: (frame, name, args, env) => new LimitedScope(frame, name, args, env),
    });
    await executor.run();
    expect(options.attempt).toHaveBeenCalledOnce();
    expect(options.reconcile).not.toHaveBeenCalled();
    expect(executor.getSnapshot().sharedState.charge).toMatchObject({
      effect: 'unknown',
      reconciled: false,
      decision: { retryLoop: { next: 'stop', reconciled: false } },
    });
  });
});
