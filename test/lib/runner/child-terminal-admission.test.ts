import { describe, expect, it, vi } from 'vitest';

import {
  type ChildContinuationEntry,
  type ChildContinuationInitial,
  createChildContinuation,
  createChildContinuationWithTerminalDisposition,
  declareTerminalDisposition,
} from '../../../src/child-continuation.js';
import { flowChart, FlowChartExecutor } from '../../../src/index.js';

const binding = { occurrence: 'parent/finance/admission', implementation: 'finance-v1' };
const refused = { kind: 'unavailable', reason: 'missing-child' };
const finished = { kind: 'finished', value: 'undisclosed' };

function fixture(cold: boolean) {
  const producer = declareTerminalDisposition(['approved']);
  const entries = { actual: 0, foreign: 0 };
  function makeChart(counter: keyof typeof entries) {
    const builder = flowChart('Open', () => undefined, 'open');
    if (cold) builder.addPausableFunction('Wait', { execute: () => 'Authorize?', resume: () => undefined }, 'wait');
    return builder
      .addFunction(
        'Settle',
        (scope) => {
          entries[counter]++;
          if (counter === 'actual') producer.offer(scope, 'approved');
          return 'undisclosed';
        },
        'settle',
      )
      .build();
  }
  const chart = makeChart('actual');
  return {
    chart,
    foreign: makeChart('foreign'),
    entries,
    registration: producer.register(chart, cold ? chart.root.next!.next! : chart.root.next!),
  };
}

describe.each(['start', 'resume'] as const)('terminal disposition admission on %s', (mode) => {
  async function prepare() {
    const { chart, foreign, entries, registration } = fixture(mode === 'resume');
    let initial: ChildContinuationInitial = { kind: 'new' };
    let entry: ChildContinuationEntry = { kind: 'start' };
    if (mode === 'resume') {
      const started = await createChildContinuation(binding, () => new FlowChartExecutor(chart), initial).advance(
        entry,
      );
      if (started.kind !== 'waiting') throw new Error('Expected a v2 wait');
      // A new native executor will restore exactly these JSON bytes.
      initial = { kind: 'restore', saved: started.saved };
      entry = { kind: 'answer', gate: started.gate, answer: true };
    }
    return { chart, foreign, entries, registration, initial, entry };
  }

  it.each(['foreign', 'same-root chart', 'method', 'checkpoint', 'accessor', 'inherited override'] as const)(
    'refuses %s before entry and allows the exact same entry afterward',
    async (variant) => {
      const { chart, foreign, entries, registration, initial, entry } = await prepare();
      const method = mode === 'start' ? 'run' : 'resume';
      const replacement = vi.fn(() => {
        throw new Error('The optional route must refuse a replacement before calling it');
      });
      class Derived extends FlowChartExecutor {}
      if (variant === 'inherited override') Object.defineProperty(Derived.prototype, method, { value: replacement });
      const wrong =
        variant === 'foreign'
          ? new FlowChartExecutor(foreign)
          : variant === 'same-root chart'
          ? new FlowChartExecutor({ ...chart })
          : new Derived(chart);
      if (variant === 'method') Object.defineProperty(wrong, method, { value: replacement });
      if (variant === 'checkpoint') Object.defineProperty(wrong, 'getCheckpoint', { value: replacement });
      if (variant === 'accessor') Object.defineProperty(wrong, method, { get: replacement });
      const exact = new FlowChartExecutor(chart);
      const load = vi.fn(() => exact).mockReturnValueOnce(wrong);
      const handle = createChildContinuationWithTerminalDisposition(binding, load, initial, registration);
      expect(await handle.advance(entry)).toEqual(refused);
      expect(replacement).not.toHaveBeenCalled();
      expect(entries).toEqual({ actual: 0, foreign: 0 });
      expect(handle.takeTerminalDisposition()).toBeUndefined();
      expect(await handle.advance(entry)).toEqual(finished);
      expect(load).toHaveBeenCalledTimes(2);
      expect(entries).toEqual({ actual: 1, foreign: 0 });
      expect(handle.takeTerminalDisposition()).toMatchObject({ value: 'approved', attempt: 1 });
      expect(handle.takeTerminalDisposition()).toBeUndefined();
    },
  );

  it('checks the method against the original native prototype', async () => {
    const { chart, entries, registration, initial, entry } = await prepare();
    const host = createChildContinuationWithTerminalDisposition(
      binding,
      () => new FlowChartExecutor(chart),
      initial,
      registration,
    );
    const replacement = vi.spyOn(FlowChartExecutor.prototype, mode === 'start' ? 'run' : 'resume');
    try {
      expect(await host.advance(entry)).toEqual(refused);
      expect(replacement).not.toHaveBeenCalled();
      expect(entries.actual).toBe(0);
    } finally {
      replacement.mockRestore();
    }
    expect(await host.advance(entry)).toEqual(finished);
    expect(entries.actual).toBe(1);
    expect(host.takeTerminalDisposition()).toMatchObject({ value: 'approved' });
  });

  it('keeps the ordinary structural execution and checkpoint methods', async () => {
    const { entry, initial } = await prepare();
    const calls: string[] = [];
    const ordinary = createChildContinuation(
      binding,
      () => ({
        run: async () => {
          calls.push('run');
          return 'decorated';
        },
        resume: async () => {
          calls.push('resume');
          return 'decorated';
        },
        getCheckpoint: () => {
          calls.push('getCheckpoint');
          return undefined;
        },
      }),
      initial,
    );
    expect(await ordinary.advance(entry)).toEqual({ kind: 'finished', value: 'decorated' });
    expect(calls).toEqual([mode === 'start' ? 'run' : 'resume', 'getCheckpoint']);
  });
});

it('declares only valid values for the exact terminal stage of a serial child', () => {
  expect(() => declareTerminalDisposition([])).toThrow('Invalid terminal disposition values');
  expect(() => declareTerminalDisposition(['approve now'])).toThrow('Invalid terminal disposition values');
  const producer = declareTerminalDisposition(['approved']);
  const { chart, foreign } = fixture(false);
  const terminal = chart.root.next;
  const foreignTerminal = foreign.root.next;
  if (!terminal || !foreignTerminal) throw new Error('Expected both fixtures to have a terminal stage');
  expect(() => producer.register(chart, foreignTerminal)).toThrow('Expected the exact last stage');
  expect(() => producer.register(chart, chart.root)).toThrow('Expected the exact last stage');
  const nonSerial = flowChart('Parent', () => undefined, 'parent')
    .addSubFlowChartNext('nested', chart, 'Child')
    .build();
  expect(() => producer.register(nonSerial, terminal)).toThrow('requires a serial child');
  expect(producer.register(chart, terminal).producer.offer).toBe(producer.offer);
});
