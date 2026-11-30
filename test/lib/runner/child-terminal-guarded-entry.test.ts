import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  type ChildContinuationEntry,
  type ChildContinuationInitial,
  createChildContinuation,
  createChildContinuationWithTerminalDisposition,
  declareTerminalDisposition,
} from '../../../src/child-continuation.js';
import { flowChart, FlowChartExecutor } from '../../../src/index.js';
import { terminalRequests } from '../../../src/lib/engine/terminalDispositionPort.js';
import { RunLease } from '../../../src/lib/runner/RunLease.js';

const binding = { occurrence: 'parent/finance/admitted', implementation: 'finance-v1' };
const refused = { kind: 'unavailable', reason: 'missing-child' };
const completed = { kind: 'finished', value: 'public-result' };

function fixture(body?: () => void) {
  const disposition = declareTerminalDisposition(['approved']);
  const enter = vi.fn(body);
  const chart = flowChart('Open', () => undefined, 'open')
    .addPausableFunction(
      'Terminal',
      {
        execute: () => ({ question: 'Continue?' }),
        resume(scope) {
          enter();
          disposition.offer(scope, 'approved');
          return 'public-result';
        },
      },
      'terminal',
    )
    .build();
  const registration = disposition.register(chart, chart.root.next!);
  const native = () => new FlowChartExecutor(chart);
  const create = (
    resolve = native as () => FlowChartExecutor | Promise<FlowChartExecutor>,
    initial: ChildContinuationInitial = { kind: 'new' },
  ) => createChildContinuationWithTerminalDisposition(binding, resolve, initial, registration);
  return { create, enter, native };
}

async function restore(source: ReturnType<typeof fixture>) {
  const opening = createChildContinuation(binding, source.native, { kind: 'new' });
  const wait = await opening.advance({ kind: 'start' });
  if (wait.kind !== 'waiting') throw new Error('Expected native wait');
  const initial = { kind: 'restore', saved: wait.saved } as const;
  const entry = { kind: 'answer', gate: wait.gate, answer: true } satisfies ChildContinuationEntry;
  return { entry, initial };
}

afterEach(() => vi.restoreAllMocks());

describe('guarded child continuation', () => {
  it('admits a start and a later native resume with separate synchronous decisions', async () => {
    const source = fixture();
    const order: string[] = [];
    const begin = RunLease.prototype.acquire;
    vi.spyOn(RunLease.prototype, 'acquire').mockImplementation(function () {
      order.push('native');
      return begin.call(this);
    });
    const handle = source.create(async () => {
      order.push('resolve');
      await Promise.resolve();
      order.push('resolved');
      return source.native();
    });
    const guard = vi.fn(() => {
      order.push('decide');
      queueMicrotask(() => order.push('later'));
      return true;
    });
    const wait = await handle.advanceWithAdmission({ kind: 'start' }, guard);
    if (wait.kind !== 'waiting') throw new Error('Expected a replacement wait');
    expect(order).toEqual(['resolve', 'resolved', 'decide', 'native', 'later']);
    expect(guard).toHaveBeenCalledOnce();
    expect(source.enter).not.toHaveBeenCalled();
    expect(handle.takeTerminalDisposition()).toBeUndefined();
    const answer = { kind: 'answer', gate: wait.gate, answer: true } satisfies ChildContinuationEntry;
    expect(await handle.advanceWithAdmission(answer, guard)).toEqual(completed);
    expect(guard).toHaveBeenCalledTimes(2);
    expect(order.slice(5)).toEqual(['resolve', 'resolved', 'decide', 'native', 'later']);
    expect(source.enter).toHaveBeenCalledOnce();
    expect(handle.takeTerminalDisposition()).toMatchObject({ value: 'approved', consumedGate: wait.gate });
    expect(handle.takeTerminalDisposition()).toBeUndefined();
  });

  it('refuses a revocation queued by the resolver and leaves the saved entry available', async () => {
    const source = fixture();
    const { initial, entry } = await restore(source);
    const native = source.native();
    const starts = vi.spyOn(RunLease.prototype, 'acquire');
    let mayEnter = true;
    const resolve = vi
      .fn(() => native)
      .mockImplementationOnce(() => {
        expect(mayEnter).toBe(true);
        queueMicrotask(() => {
          mayEnter = false;
        });
        return native;
      });
    const host = source.create(resolve, initial);
    const decide = vi.fn(() => mayEnter);
    expect(await host.advanceWithAdmission(entry, decide)).toEqual(refused);
    expect(decide).toHaveBeenCalledOnce();
    expect(starts).not.toHaveBeenCalled();
    expect(source.enter).not.toHaveBeenCalled();
    expect(terminalRequests.has(native)).toBe(false);
    expect(host.takeTerminalDisposition()).toBeUndefined();
    mayEnter = true;
    expect(await host.advanceWithAdmission(entry, decide)).toEqual(completed);
    expect(starts).toHaveBeenCalledOnce();
    expect(source.enter).toHaveBeenCalledOnce();
    expect(host.takeTerminalDisposition()).toMatchObject({ value: 'approved', revision: 2 });
  });

  it('checks expiry after pending preparation and keeps a competing attempt outside the guard', async () => {
    const source = fixture();
    const { initial, entry } = await restore(source);
    const starts = vi.spyOn(RunLease.prototype, 'acquire');
    let now = 0;
    let release: (executor: FlowChartExecutor) => void = () => undefined;
    const pending = new Promise<FlowChartExecutor>((resolve) => {
      release = resolve;
    });
    const host = source.create(() => pending, initial);
    const decide = vi.fn(() => now < 5);
    const first = host.advanceWithAdmission(entry, decide);
    expect(await host.advanceWithAdmission(entry, decide)).toEqual({ kind: 'unavailable', reason: 'in-flight' });
    expect(decide).not.toHaveBeenCalled();
    now = 5;
    release(source.native());
    expect(await first).toEqual(refused);
    expect(decide).toHaveBeenCalledOnce();
    expect(starts).not.toHaveBeenCalled();
    expect(source.enter).not.toHaveBeenCalled();
  });

  it('keeps stale gates and unsupported native executors outside the decision', async () => {
    const source = fixture();
    const { initial, entry } = await restore(source);
    const native = source.native();
    const prohibited = vi.fn(() => {
      throw new Error('unexpected call');
    });
    Object.defineProperty(native, 'resume', { get: prohibited });
    const load = vi.fn(() => native);
    const host = source.create(load, initial);
    expect(await host.advanceWithAdmission({ ...entry, gate: { ...entry.gate, id: 'stale' } }, prohibited)).toEqual({
      kind: 'unavailable',
      reason: 'wrong-gate',
    });
    expect(load).not.toHaveBeenCalled();
    expect(await host.advanceWithAdmission(entry, prohibited)).toEqual(refused);
    expect(load).toHaveBeenCalledOnce();
    expect(prohibited).not.toHaveBeenCalled();
  });

  it('normalizes false, thrown, missing and unsupported return values without entering native code', async () => {
    const source = fixture();
    const { initial, entry } = await restore(source);
    const native = source.native();
    const starts = vi.spyOn(RunLease.prototype, 'acquire');
    const foreignGetter = vi.fn(() => {
      throw new Error('foreign getter');
    });
    const foreign = Object.defineProperty({}, 'then', { get: foreignGetter });
    const host = source.create(() => native, initial);
    const fail = () => {
      throw new Error('private host decision error');
    };
    for (const invalid of [
      undefined,
      false,
      () => false,
      fail,
      () => 1,
      () => foreign,
      () => Promise.resolve(true),
      () => Promise.reject(new Error('ordinary rejection')),
    ]) {
      expect(await host.advanceWithAdmission(entry, invalid as () => boolean)).toEqual(refused);
      expect(host.takeTerminalDisposition()).toBeUndefined();
    }
    expect(starts).not.toHaveBeenCalled();
    expect(terminalRequests.has(native)).toBe(false);
    expect(foreignGetter).not.toHaveBeenCalled();
    expect(source.enter).not.toHaveBeenCalled();
    expect(await host.advanceWithAdmission(entry, () => true)).toEqual(completed);
    expect(starts).toHaveBeenCalledOnce();
    expect(source.enter).toHaveBeenCalledOnce();
  });

  it('leaves cancellation authority with the host and preserves native cancellation after a true decision', async () => {
    const source = fixture();
    const { initial, entry } = await restore(source);
    const cancel = new AbortController();
    const error = new Error('native cancellation');
    const starts = vi.spyOn(RunLease.prototype, 'acquire');
    const host = source.create(() => {
      queueMicrotask(() => cancel.abort(error));
      return source.native();
    }, initial);
    const answer = { ...entry, options: { signal: cancel.signal } };
    expect(await host.advanceWithAdmission(answer, () => !cancel.signal.aborted)).toEqual(refused);
    expect(starts).not.toHaveBeenCalled();
    await expect(host.advanceWithAdmission(answer, () => true)).rejects.toBe(error);
    expect(starts).toHaveBeenCalledOnce();
    expect(source.enter).not.toHaveBeenCalled();
    expect(host.takeTerminalDisposition()).toBeUndefined();
  });

  it('preserves the original native error after the guard admits execution', async () => {
    const thrown = new Error('native terminal failure');
    const source = fixture(() => {
      throw thrown;
    });
    const { initial, entry } = await restore(source);
    const host = source.create(source.native, initial);
    await expect(host.advanceWithAdmission(entry, () => true)).rejects.toBe(thrown);
    expect(source.enter).toHaveBeenCalledOnce();
    expect(host.takeTerminalDisposition()).toBeUndefined();
    expect(await host.advanceWithAdmission(entry, () => true)).toEqual({ kind: 'unavailable', reason: 'retired' });
  });

  it('keeps the guarded method on the optional handle only', async () => {
    const source = fixture();
    const ordinary = createChildContinuation(binding, source.native, { kind: 'new' });
    expect(Object.keys(ordinary)).toEqual(['advance']);
    const { entry, initial } = await restore(source);
    const optional = source.create(source.native, initial);
    expect(typeof optional.advanceWithAdmission).toBe('function');
    expect(await optional.advance(entry)).toEqual(completed);
    expect(optional.takeTerminalDisposition()).toMatchObject({ value: 'approved' });
  });
});
