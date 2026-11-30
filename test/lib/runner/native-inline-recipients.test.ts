import { describe, expect, it, vi } from 'vitest';

import {
  type ChildContinuationInitial,
  type NativeInlineChildSelection,
  createChildContinuationWithTerminalDisposition,
  createNativeInlineRecipientOwner,
  declareTerminalDisposition,
} from '../../../src/child-continuation.js';
import { createRunLifecycle, flowChart, FlowChartExecutor } from '../../../src/index.js';

const unavailable = 'Native inline recipients unavailable';
const selected = { occurrence: 'root/middle/leaf', implementation: 'leaf-v1' };

function childFixture(wait: boolean) {
  const authority = createNativeInlineRecipientOwner();
  const disposition = declareTerminalDisposition(['approved']);
  const body = vi.fn();
  const admit = vi.fn(() => true);
  const first = vi.fn(() => ({ question: 'First?' }));
  const second = vi.fn(() => ({ question: 'Second?' }));
  const answered = vi.fn();
  const builder = flowChart('open', () => undefined, 'open');
  if (wait) {
    builder.addPausableFunction('first', { execute: first, resume: answered }, 'first');
    builder.addPausableFunction('second', { execute: second, resume: answered }, 'second');
  }
  const chart = builder
    .addFunction(
      'terminal',
      (scope) => {
        expect(authority.covers(scope)).toBe(true);
        body();
        scope.$setValue('receipt', 'committed');
        scope.$emit('result', 'public');
        disposition.offer(scope, 'approved');
        return 'public';
      },
      'terminal',
    )
    .build();
  const terminal = wait ? chart.root.next!.next!.next! : chart.root.next!;
  const registration = disposition.register(chart, terminal);
  function create(
    initial: ChildContinuationInitial = { kind: 'new' },
    selection: NativeInlineChildSelection = { ...selected, kind: 'start' },
  ) {
    const executor = new FlowChartExecutor(chart);
    const callbacks = {
      id: 'enrolled',
      onWrite: vi.fn(),
      onEmit: vi.fn(),
      onPause: vi.fn(),
      onResume: vi.fn(),
      toSnapshot: vi.fn(() => ({ name: 'approved capture', data: 'bound' })),
    };
    const recipients = authority.childSetup(executor, selection, { attachments: [{ recorder: callbacks }] }, chart);
    const handle = createChildContinuationWithTerminalDisposition(
      selected,
      () => executor,
      initial,
      registration,
      recipients,
    );
    return { executor, callbacks, handle, recipients };
  }
  return { authority, chart, create, registration, body, admit, first, second, answered };
}

describe('protected native inline recipients', () => {
  it('delivers the original hooks and snapshot callback on the actual initial finishing executor', async () => {
    const fixture = childFixture(false);
    const { executor, callbacks, handle } = fixture.create();
    const retainedEmit = callbacks.onEmit;
    const retainedSnapshot = callbacks.toSnapshot;
    const replacement = vi.fn(() => ({ name: 'replacement', data: 'foreign' }));
    callbacks.onEmit = replacement;
    callbacks.toSnapshot = replacement;
    const attempted = vi.fn();
    const getter = vi.fn(() => 'foreign');
    const unknown = Object.defineProperty({ id: '', onEmit: attempted }, 'delivery', { get: getter });
    const result = await handle.advanceWithAdmission({ kind: 'start' }, () => {
      expect(() => executor.attachCombinedRecorder(unknown)).toThrow(unavailable);
      expect(() => executor.getSnapshot()).toThrow(unavailable);
      expect(getter).not.toHaveBeenCalled();
      expect(() => executor.detachCombinedRecorder('enrolled')).toThrow(TypeError);
      return true;
    });
    expect(result).toEqual({ kind: 'finished', value: 'public' });
    expect(handle.takeTerminalDisposition()).toMatchObject({ occurrence: selected.occurrence, revision: 1 });
    expect(retainedEmit).toHaveBeenCalledOnce();
    expect(callbacks.onWrite).toHaveBeenCalledOnce();
    expect(executor.getSnapshot().recorders).toContainEqual({
      id: 'enrolled',
      name: 'approved capture',
      data: 'bound',
    });
    expect(retainedSnapshot).toHaveBeenCalledOnce();
    expect(replacement).not.toHaveBeenCalled();
    expect(attempted).not.toHaveBeenCalled();
    await expect(executor.run()).rejects.toThrow(unavailable);
  });

  it('restores two JSON waits onto separate qualified executors', async () => {
    const f = childFixture(true);
    let current = f.create();
    let outcome = await current.handle.advanceWithAdmission({ kind: 'start' }, f.admit);
    const revisions: number[] = [];
    for (const answer of ['yes', 'confirm']) {
      if (outcome.kind !== 'waiting') throw new Error('Expected a native wait');
      revisions.push(outcome.gate.revision);
      const { saved, gate } = JSON.parse(JSON.stringify(outcome));
      const next = f.create({ kind: 'restore', saved }, { ...selected, kind: 'answer', gate });
      expect(next.executor).not.toBe(current.executor);
      expect(
        await next.handle.advanceWithAdmission({ kind: 'answer', gate: { ...gate, id: 'stale' }, answer }, f.admit),
      ).toMatchObject({ kind: 'unavailable', reason: 'wrong-gate' });
      current = next;
      outcome = await current.handle.advanceWithAdmission({ kind: 'answer', gate, answer }, f.admit);
    }
    expect(revisions).toEqual([1, 2]);
    expect(outcome).toEqual({ kind: 'finished', value: 'public' });
    expect(f.admit).toHaveBeenCalledTimes(3);
    expect(f.first).toHaveBeenCalledOnce();
    expect(f.second).toHaveBeenCalledOnce();
    expect(f.answered).toHaveBeenCalledTimes(2);
    expect(f.body).toHaveBeenCalledOnce();
    expect(current.callbacks.onEmit).toHaveBeenCalledOnce();
    expect(current.handle.takeTerminalDisposition()).toMatchObject({ revision: 3, consumedGate: { revision: 2 } });
  });

  it('refuses a foreign receipt and same-ID pre-attached receiver before the guard or body', async () => {
    const f = childFixture(false);
    const { recipients } = f.create();
    const actual = new FlowChartExecutor(f.chart);
    const guarded = (executor: FlowChartExecutor, proof: typeof recipients) =>
      createChildContinuationWithTerminalDisposition(selected, () => executor, { kind: 'new' }, f.registration, proof);
    await expect(guarded(actual, recipients).advanceWithAdmission({ kind: 'start' }, f.admit)).rejects.toThrow(
      unavailable,
    );
    const lookalike = vi.fn();
    actual.attachCombinedRecorder({ id: 'enrolled', onEmit: lookalike });
    const own = f.authority.childSetup(actual, { ...selected, kind: 'start' }, {}, f.chart);
    await expect(guarded(actual, own).advanceWithAdmission({ kind: 'start' }, f.admit)).rejects.toThrow(unavailable);
    expect(lookalike).not.toHaveBeenCalled();
    expect(f.admit).not.toHaveBeenCalled();
    expect(f.body).not.toHaveBeenCalled();
  });

  it('refuses a crossed occurrence, consumed gate or owned root even with a genuine executor', async () => {
    const f = childFixture(true);
    const initial = f.create();
    const wait = await initial.handle.advanceWithAdmission({ kind: 'start' }, f.admit);
    if (wait.kind !== 'waiting') throw new Error('Expected first wait');
    const wrong = f.create(
      { kind: 'restore', saved: wait.saved },
      {
        ...selected,
        kind: 'answer',
        gate: { ...wait.gate, id: 'foreign' },
      },
    );
    await expect(
      wrong.handle.advanceWithAdmission({ kind: 'answer', gate: wait.gate, answer: true }, f.admit),
    ).rejects.toThrow(unavailable);
    const executor = new FlowChartExecutor(f.chart);
    const ticket = f.authority.childSetup(executor, { ...selected, occurrence: 'foreign', kind: 'start' }, {}, f.chart);
    const crossed = createChildContinuationWithTerminalDisposition(
      selected,
      () => executor,
      { kind: 'new' },
      f.registration,
      ticket,
    );
    await expect(crossed.advanceWithAdmission({ kind: 'start' }, f.admit)).rejects.toThrow(unavailable);
    expect(f.admit).toHaveBeenCalledOnce();
    expect(f.answered).not.toHaveBeenCalled();

    const rootBody = vi.fn();
    const chart = flowChart('root', rootBody, 'root').build();
    const lifecycle = createRunLifecycle(chart, { runnerId: 'reused' });
    const setup = await lifecycle.withRun((run) => f.authority.rootSetup(run, {}, chart));
    await expect(lifecycle.withRun((run) => run.execute({ kind: 'run' }, setup))).rejects.toThrow(unavailable);
    expect(rootBody).not.toHaveBeenCalled();
  });

  it('keeps the sealed executor out of a re-entrant run during the final entry decision', async () => {
    const { create, body } = childFixture(false);
    const { executor, handle } = create();
    let competing: Promise<unknown> | undefined;
    expect(
      await handle.advanceWithAdmission({ kind: 'start' }, () => {
        competing = executor.run();
        return false;
      }),
    ).toMatchObject({ kind: 'unavailable' });
    await expect(competing).rejects.toThrow(unavailable);
    expect(body).not.toHaveBeenCalled();
  });

  it('binds the actual mounted component and preserves inherited scope and flow delivery', async () => {
    const authority = createNativeInlineRecipientOwner();
    const alien = vi.fn();
    const other = createNativeInlineRecipientOwner();
    const componentWrite = vi.fn();
    const localError = vi.fn();
    const rootWrite = vi.fn();
    const entered = vi.fn();
    const child = flowChart(
      'child',
      (scope) => {
        expect(authority.covers(scope)).toBe(true);
        expect(other.covers(scope)).toBe(false);
        expect(() => scope.$attachScopeRecorder({ id: 'alien', onEmit: alien })).toThrow(unavailable);
        scope.$setValue('approved', true);
        scope.$emit('observe', true);
        entered();
      },
      'child',
    ).build();
    const mounted = createRunLifecycle(child, {
      runnerId: 'mounted',
      componentSetup: authority.componentSetup((_, enroll) => ({
        recorder: enroll({ id: 'component', onWrite: componentWrite, onError: localError }),
      })),
    });
    mounted.slot('component');
    const chart = flowChart('root', () => undefined, 'root')
      .addSubFlowChartNext('mount', child, 'mount')
      .build();
    const lifecycle = createRunLifecycle(chart, { runnerId: 'root' });
    const rootFlow = vi.fn();
    const observer = {
      id: 'outer',
      onWrite: rootWrite,
      onSubflowEntry: rootFlow,
      onEmit: () => {
        throw new Error('recorder error');
      },
    };
    await lifecycle.withRun((run) =>
      run.execute({ kind: 'run' }, authority.rootSetup(run, { attachments: [{ recorder: observer }] }, chart)),
    );
    expect(entered).toHaveBeenCalledOnce();
    expect(componentWrite).toHaveBeenCalledOnce();
    expect(rootWrite).toHaveBeenCalledOnce();
    expect(rootFlow).toHaveBeenCalledOnce();
    expect(localError).toHaveBeenCalledOnce();
    expect(alien).not.toHaveBeenCalled();
  });

  it.each(['foreign-factory', 'unenrolled-hook'] as const)(
    'refuses %s before an origin notice or stage',
    async (mode) => {
      const scopeBody = vi.fn();
      const origin = vi.fn();
      const callback = vi.fn();
      const setupEntered = vi.fn();
      const chart = flowChart('root', scopeBody, 'root').build();
      const authority = createNativeInlineRecipientOwner();
      const componentSetup = (
        mode === 'foreign-factory' ? createNativeInlineRecipientOwner() : authority
      ).componentSetup(() => {
        setupEntered();
        return { recorder: { id: 'foreign-hook', onWrite: callback } };
      });
      const lifecycle = createRunLifecycle(chart, { runnerId: 'root', componentSetup });
      lifecycle.slot('component');
      await expect(
        lifecycle.withRun((run) => run.execute({ kind: 'run' }, authority.rootSetup(run, { onOrigin: origin }, chart))),
      ).rejects.toThrow(unavailable);
      expect(origin).not.toHaveBeenCalled();
      expect(scopeBody).not.toHaveBeenCalled();
      expect(callback).not.toHaveBeenCalled();
      expect(setupEntered).toHaveBeenCalledTimes(mode === 'foreign-factory' ? 0 : 1);
    },
  );

  it('still calls ordinary unenrolled inline and deferred observers', async () => {
    const ordinaryChart = flowChart('root', (scope) => scope.$emit('normal', true), 'root').build();
    const executor = new FlowChartExecutor(ordinaryChart);
    const inline = vi.fn();
    const deferred = vi.fn();
    executor.attachCombinedRecorder({ id: 'ordinary', onEmit: inline });
    executor.attachCombinedRecorder({ id: 'deferred', onEmit: deferred }, { delivery: 'deferred' });
    await executor.run();
    await executor.drainObservers();
    expect(inline).toHaveBeenCalledOnce();
    expect(deferred).toHaveBeenCalledOnce();
  });
});
