import { describe, expect, it, vi } from 'vitest';

import { ScopeFacade } from '../../../src/advanced.js';
import type { AttemptContext, CallOptions, RetryPolicy } from '../../../src/index.js';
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
