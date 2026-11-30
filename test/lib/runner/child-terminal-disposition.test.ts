import { describe, expect, it, vi } from 'vitest';

import {
  createChildContinuationWithTerminalDisposition,
  declareTerminalDisposition,
  isTerminalDispositionRegistration,
} from '../../../src/child-continuation.js';
import { flowChart, FlowChartExecutor } from '../../../src/index.js';
import { StageContext } from '../../../src/lib/memory/StageContext.js';

const binding = { occurrence: 'parent/finance/2', implementation: 'finance@synthetic' };
const completed = { kind: 'finished', value: 'same-public-result' };

function terminalFixture(
  options: {
    body?: (scope: any, offer: (value: 'approved' | 'declined') => boolean) => void;
    retries?: boolean;
  } = {},
) {
  const declared = declareTerminalDisposition(['approved', 'declined']);
  const entries: boolean[] = [];
  const builder = flowChart(
    'Terminal',
    (scope) => {
      const offer = (value: 'approved' | 'declined') => {
        const accepted = declared.offer(scope, value);
        entries.push(accepted);
        return accepted;
      };
      if (options.body) options.body(scope, offer);
      else offer('approved');
      return 'same-public-result';
    },
    'terminal',
  );
  if (options.retries) builder.retry({ attempts: 2, retryOn: () => true });
  const chart = builder.build();
  const executor = new FlowChartExecutor(chart);
  const registration = declared.register(chart, chart.root);
  const handle = createChildContinuationWithTerminalDisposition(binding, () => executor, { kind: 'new' }, registration);
  return { chart, handle, executor, entries, registration };
}

describe('private child terminal disposition', () => {
  it('recognizes exact registration identity without touching the input or running a stage', () => {
    const declare = declareTerminalDisposition(['approved']);
    const enter = vi.fn();
    const chart = flowChart('Terminal', enter, 'terminal').build();
    const registration = declare.register(chart, chart.root);
    const trap = vi.fn(() => {
      throw new Error('registration check touched the input');
    });
    const foreignShape = Object.defineProperty({}, 'producer', { get: trap });
    const wrapped = Proxy.revocable(registration, { get: trap, has: trap, getPrototypeOf: trap });

    expect(isTerminalDispositionRegistration(registration)).toBe(true);
    for (const candidate of [
      undefined,
      null,
      'registration',
      42,
      true,
      Symbol('registration'),
      trap,
      { ...registration },
      Object.create(registration),
      foreignShape,
      wrapped.proxy,
    ]) {
      expect(isTerminalDispositionRegistration(candidate)).toBe(false);
    }
    wrapped.revoke();
    expect(isTerminalDispositionRegistration(wrapped.proxy)).toBe(false);
    expect(trap).not.toHaveBeenCalled();
    expect(enter).not.toHaveBeenCalled();
  });

  it('proves the actual terminal resume between two independent native executors, with public values unchanged', async () => {
    const declared = declareTerminalDisposition(['verified-approved', 'verified-declined']);
    let earlier: boolean | undefined;
    const chart = flowChart(
      'Provisional',
      (scope) => {
        scope.credits = 2;
        earlier = declared.offer(scope, 'verified-approved');
      },
      'earlier',
    )
      .addPausableFunction(
        'Terminal',
        {
          execute: () => ({ question: 'Proceed?' }),
          resume: (scope) => {
            scope.credits = 2;
            declared.offer(scope, 'verified-declined');
            return 'same-public-result';
          },
        },
        'terminal',
      )
      .build();
    const registration = declared.register(chart, chart.root.next!);
    const opening = createChildContinuationWithTerminalDisposition(
      binding,
      () => new FlowChartExecutor(chart),
      { kind: 'new' },
      registration,
    );
    const wait = await opening.advance({ kind: 'start' });
    if (wait.kind !== 'waiting') throw new Error('Expected native wait');
    expect(earlier).toBe(false);
    expect(opening.takeTerminalDisposition()).toBeUndefined();
    expect(JSON.parse(wait.saved).checkpoint.checkpointVersion).toBe(2);
    expect(wait.saved).not.toContain('verified-');
    const native = new FlowChartExecutor(chart);
    const load = vi.fn(() => native);
    const restored = createChildContinuationWithTerminalDisposition(
      binding,
      load,
      { kind: 'restore', saved: wait.saved },
      registration,
    );
    expect((await restored.advance({ kind: 'answer', gate: { ...wait.gate, revision: 2 }, answer: true })).kind).toBe(
      'unavailable',
    );
    expect(load).not.toHaveBeenCalled();
    expect(await restored.advance({ kind: 'answer', gate: wait.gate, answer: true })).toEqual(completed);
    expect(native.getSnapshot().sharedState).toMatchObject({ credits: 2 });
    expect(JSON.stringify(native.getSnapshot())).not.toContain('verified-');
    const result = restored.takeTerminalDisposition();
    expect(result).toMatchObject({
      ...binding,
      value: 'verified-declined',
      runtimeStageId: expect.stringMatching(/^terminal#/),
      runId: expect.any(String),
      attempt: 1,
      consumedGate: wait.gate,
      revision: 2,
      commit: expect.any(Symbol),
    });
    expect(result?.runId).not.toBe(JSON.parse(wait.saved).checkpoint.pausedExecution.runId);
    expect(restored.takeTerminalDisposition()).toBeUndefined();
    expect(await restored.advance({ kind: 'answer', gate: wait.gate, answer: true })).toEqual({
      kind: 'unavailable',
      reason: 'retired',
    });
  });

  it('discarded the first native attempt and records only the fresh retry', async () => {
    let attempts = 0;
    const result = terminalFixture({
      retries: true,
      body(_scope, offer) {
        attempts++;
        offer(attempts === 1 ? 'approved' : 'declined');
        if (attempts === 1) throw new Error('synthetic retry');
      },
    });
    expect(await result.handle.advance({ kind: 'start' })).toEqual(completed);
    expect(attempts).toBe(2);
    expect(result.entries).toEqual([true, true]);
    expect(result.handle.takeTerminalDisposition()).toMatchObject({ value: 'declined', attempt: 2, revision: 1 });
  });

  it('does not reuse a candidate from a replaced attempt or admit a duplicate', async () => {
    let attempts = 0;
    const replacement = terminalFixture({
      retries: true,
      body(_scope, offer) {
        if (++attempts === 1) {
          offer('approved');
          throw new Error('synthetic retry');
        }
      },
    });
    expect(await replacement.handle.advance({ kind: 'start' })).toEqual(completed);
    expect(replacement.entries).toEqual([true]);
    expect(replacement.handle.takeTerminalDisposition()).toBeUndefined();
    const duplicate = terminalFixture({
      body(_scope, offer) {
        offer('approved');
        offer('declined');
      },
    });
    expect(await duplicate.handle.advance({ kind: 'start' })).toEqual(completed);
    expect(duplicate.entries).toEqual([true, false]);
    expect(duplicate.handle.takeTerminalDisposition()).toBeUndefined();
  });

  it('refuses a structural executor on the optional door', async () => {
    const { registration } = terminalFixture();
    const run = vi.fn(async () => 'same-public-result');
    const structural = createChildContinuationWithTerminalDisposition(
      binding,
      () => ({
        run,
        resume: run,
        getCheckpoint: () => undefined,
      }),
      { kind: 'new' },
      registration,
    );
    expect(await structural.advance({ kind: 'start' })).toEqual({ kind: 'unavailable', reason: 'missing-child' });
    expect(run).not.toHaveBeenCalled();
  });

  it('preserves original commit errors and never offers evidence after a commit throws', async () => {
    const failure = new Error('synthetic native commit error');
    const { handle, executor } = terminalFixture({
      body(scope, offer) {
        scope.net = 1;
        offer('approved');
      },
    });
    const originalCommit = StageContext.prototype.commit;
    const commit = vi
      .spyOn(StageContext.prototype, 'commit')
      .mockImplementation(function (this: StageContext, ...args) {
        originalCommit.apply(this, args);
        throw failure;
      });
    try {
      await expect(handle.advance({ kind: 'start' })).rejects.toBe(failure);
      expect(commit).toHaveBeenCalledTimes(1);
      expect(executor.getSnapshot().sharedState).toMatchObject({ net: 1 });
      expect(handle.takeTerminalDisposition()).toBeUndefined();
    } finally {
      commit.mockRestore();
    }
  });

  it('retires an untaken result when that native executor starts a later leg', async () => {
    const { handle, executor } = terminalFixture();
    expect(await handle.advance({ kind: 'start' })).toEqual(completed);
    await executor.run();
    expect(handle.takeTerminalDisposition()).toBeUndefined();
  });

  it('does not serve a selected stage when runtime control goes on to another node', async () => {
    const declared = declareTerminalDisposition(['approved']);
    const chart = flowChart(
      'Terminal',
      (scope) => {
        declared.offer(scope, 'approved');
        return { name: 'Dynamic', next: { name: 'Other', id: 'other', fn: () => 'same-public-result' } };
      },
      'terminal',
    ).build();
    const handle = createChildContinuationWithTerminalDisposition(
      binding,
      () => new FlowChartExecutor(chart),
      { kind: 'new' },
      declared.register(chart, chart.root),
    );
    expect(await handle.advance({ kind: 'start' })).toEqual(completed);
    expect(handle.takeTerminalDisposition()).toBeUndefined();
  });
});

describe('terminal disposition cancellation', () => {
  it.each([false, true])('keeps ordinary completion intact when body cancellation is %s', async (abort) => {
    const controller = new AbortController();
    const { handle, entries } = terminalFixture({
      body(_scope, offer) {
        offer('approved');
        if (abort) controller.abort();
      },
    });
    expect(await handle.advance({ kind: 'start', options: { signal: controller.signal } })).toEqual(completed);
    expect(entries).toEqual([true]);
    expect(handle.takeTerminalDisposition()?.value).toBe(abort ? undefined : 'approved');
  });

  it.each([false, true])('handles cancellation inside the native commit, enabled=%s', async (abort) => {
    const controller = new AbortController();
    const { handle } = terminalFixture();
    const nativeCommit = StageContext.prototype.commit;
    const commit = vi
      .spyOn(StageContext.prototype, 'commit')
      .mockImplementation(function (this: StageContext, ...args) {
        const result = nativeCommit.apply(this, args);
        if (abort) controller.abort();
        return result;
      });
    try {
      expect(await handle.advance({ kind: 'start', options: { signal: controller.signal } })).toEqual(completed);
      expect(commit).toHaveBeenCalledTimes(1);
      expect(handle.takeTerminalDisposition()?.value).toBe(abort ? undefined : 'approved');
    } finally {
      commit.mockRestore();
    }
  });

  it.each(['direct', 'env'] as const)(
    'uses the original %s signal even after the native composite was disposed',
    async (source) => {
      const direct = new AbortController();
      const env = new AbortController();
      let composed: AbortSignal | undefined;
      const { handle } = terminalFixture({
        body(scope, offer) {
          composed = scope.$getEnv().signal;
          offer('approved');
        },
      });
      expect(
        await handle.advance({ kind: 'start', options: { signal: direct.signal, env: { signal: env.signal } } }),
      ).toEqual(completed);
      expect(composed).toBeDefined();
      expect(composed).not.toBe(direct.signal);
      expect(composed).not.toBe(env.signal);
      (source === 'direct' ? direct : env).abort();
      expect(composed?.aborted).toBe(false);
      expect(handle.takeTerminalDisposition()).toBeUndefined();
      expect(handle.takeTerminalDisposition()).toBeUndefined();
    },
  );

  it('preserves the exact native rejection when the rejecting terminal also cancels', async () => {
    const controller = new AbortController();
    const failure = new Error('native rejection');
    const { handle, entries } = terminalFixture({
      body(_scope, offer) {
        offer('approved');
        controller.abort();
        throw failure;
      },
    });
    await expect(handle.advance({ kind: 'start', options: { signal: controller.signal } })).rejects.toBe(failure);
    expect(entries).toEqual([true]);
    expect(handle.takeTerminalDisposition()).toBeUndefined();
  });
});
