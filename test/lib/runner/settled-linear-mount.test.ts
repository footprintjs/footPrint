import { RecordFrame, SharedMemory } from 'foottrace/write';
import { expect, it, vi } from 'vitest';

import { flowChart, FlowChartExecutor, interrupt } from '../../../src/index.js';
import { FlowchartTraverser } from '../../../src/lib/engine/traversal/FlowchartTraverser.js';
import { createDeclaredMounts } from '../../../src/lib/memory/declaredMountSettlement.js';
import { StageContext } from '../../../src/lib/memory/StageContext.js';
import { settledMount } from '../../../src/mount-settlement.js';
import cases from '../../fixtures/settled-mount/cases.cjs';

const api = { flowChart, FlowChartExecutor, StageContext, settledMount, RecordFrame, SharedMemory };

it.each(cases.modes)('qualifies the %s mounted control', async (mode: string) => {
  const row = await cases.exercise(api, mode, true);
  cases.assertCase(row);
});

function chart() {
  const child = flowChart('Child', () => ({}), 'child').build();
  return { base: flowChart('Parent', () => {}, 'parent'), child };
}
const options = { outputMapper: () => ({}) };

it('rejects copied and reused declarations', () => {
  const { base, child } = chart();
  const issued = settledMount(options);
  expect(() => base.addSubFlowChartNext('copied', child, 'Copied', { ...issued })).toThrow('declaration unavailable');
  base.addSubFlowChartNext('first', child, 'First', issued);
  expect(() => base.addSubFlowChartNext('second', child, 'Second', issued)).toThrow('declaration unavailable');
});

it('requires a finalized executable successor and does not bless a rebuild edit', () => {
  const candidate = chart();
  candidate.base.addSubFlowChartNext('selected', candidate.child, 'Selected', settledMount(options));
  expect(() => candidate.base.build()).toThrow('declaration unavailable');
  candidate.base.addFunction('Next', () => {}, 'next');
  const first = candidate.base.build();
  expect(candidate.base.build().root).toBe(first.root);
  first.root.next!.next = { ...first.root.next!.next! };
  expect(() => candidate.base.build()).toThrow('declaration unavailable');
});

it('refuses accessor options at declaration', () => {
  let reads = 0;
  expect(() =>
    settledMount({
      ...options,
      get inputMapper() {
        reads++;
        return () => ({});
      },
    }),
  ).toThrow('declaration unavailable');
  expect(reads).toBe(0);
});

it('refuses symbol accessors without evaluating them', () => {
  const extra = Symbol('extra');
  let reads = 0;
  expect(() =>
    settledMount({
      ...options,
      get [extra]() {
        reads++;
        return true;
      },
    }),
  ).toThrow('declaration unavailable');
  expect(reads).toBe(0);
});

it('requires an output mapper and refuses re-issuing a declaration', () => {
  expect(() => settledMount({} as never)).toThrow('declaration unavailable');
  expect(() => settledMount(settledMount(options))).toThrow('declaration unavailable');
});

it('binds the effective successor selected from the native name fallback', () => {
  const mounts = createDeclaredMounts();
  const builder = {};
  const offered = settledMount(options);
  const successor = { id: 'after-id', name: 'After' };
  const authored = { id: 'mount', name: 'Mount', subflowMountOptions: offered, next: successor };
  const stageMap = new Map([[successor.name, () => {}]]);
  const graph = { root: authored, stageMap };
  mounts.offer(offered);
  mounts.declare(builder, authored);
  mounts.finalize(builder, graph);
  const resolved = { ...authored };
  mounts.resolve(authored, resolved, graph);
  const selected = mounts.select(resolved);
  expect(selected?.options).toBe(offered);
  expect(() => selected?.verify()).not.toThrow();
  stageMap.set(successor.id, () => {});
  expect(() => selected?.verify()).toThrow('declaration unavailable');
});

it('refuses a saved mount resumption before another child body or mapper enters', async () => {
  const prototype = RecordFrame.prototype;
  const original = Object.getOwnPropertyDescriptor(prototype, 'observeCommit');
  if (!original) {
    Object.defineProperty(prototype, 'observeCommit', {
      configurable: true,
      value: () => {
        throw Error('writer should not enter');
      },
    });
  }
  const calls = { child: 0, output: 0, next: 0 };
  try {
    const child = flowChart(
      'Child',
      (scope) => {
        calls.child++;
        return interrupt(scope, { reason: 'Synthetic approval' });
      },
      'child',
    ).build();
    const parent = flowChart('Parent', () => {}, 'parent')
      .addSubFlowChartNext(
        'mount',
        child,
        'Mount',
        settledMount({
          outputMapper: () => {
            calls.output++;
            return {};
          },
        }),
      )
      .addFunction(
        'After',
        () => {
          calls.next++;
        },
        'after',
      )
      .build();
    const first = new FlowChartExecutor(parent);
    await first.run();
    expect(first.getCheckpoint()).toBeDefined();
    const saved = JSON.parse(JSON.stringify(first.getCheckpoint()));
    await expect(new FlowChartExecutor(parent).resume(saved, true)).rejects.toThrow('require unpaused entry');
    expect(calls).toEqual({ child: 1, output: 0, next: 0 });
  } finally {
    if (!original) Reflect.deleteProperty(prototype, 'observeCommit');
  }
});

it('refuses the step after a mount that kept its failure with a rejection, never with a throw', async () => {
  // The walker's router is not `async`. A throw out of it would settle the run a turn before every other failure.
  const router = vi.spyOn(FlowchartTraverser.prototype as any, 'executeNodeStep');
  try {
    const failing = flowChart('Child', () => Promise.reject(new Error('child failed')), 'child').build();
    let ran = false;
    const parent = flowChart('Parent', () => {}, 'parent')
      .addSubFlowChartNext('m', failing, 'M', settledMount({ ...options, catchError: { into: 'kept' } } as never))
      .addFunction(
        'Next',
        () => {
          ran = true;
        },
        'next',
      )
      .build();
    await expect(new FlowChartExecutor(parent).run()).rejects.toThrow('no admitted parent settlement');
    expect(ran).toBe(false);
    expect(router.mock.results.map(({ type }) => type)).not.toContain('throw');
    await expect(router.mock.results.at(-1)!.value).rejects.toThrow('no admitted parent settlement');
  } finally {
    router.mockRestore();
  }
});
