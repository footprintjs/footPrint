import { keysReadFromExecutionTree } from 'foottrace';
import { RecordFrame } from 'foottrace/write';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { flowChart, FlowChartExecutor } from '../../../src/index.js';
import type { MountStamp } from '../../../src/lib/memory/nativeMountPort.js';
import { checkedTerminalMount, settledMount } from '../../../src/mount-settlement.js';

const writer = RecordFrame.prototype;
const nativeObserver = Object.getOwnPropertyDescriptor(writer, 'observeCommit');

beforeEach(() => {
  if (nativeObserver) return;
  // The locked writer performs the commit. This observer supplies only its landing receipt.
  Object.defineProperty(writer, 'observeCommit', {
    configurable: true,
    value(this: RecordFrame) {
      let generation: symbol | undefined;
      return {
        commit: (stamp: MountStamp) => {
          this.commit(stamp);
          generation = Symbol('test landing');
        },
        take: () => generation && { kind: 'landed', generation },
        dispose: () => {},
      };
    },
  });
});

afterEach(() => {
  if (!nativeObserver) Reflect.deleteProperty(writer, 'observeCommit');
});

const quiet = { debug() {}, info() {}, log() {}, warn() {}, error() {} };

it('orders mapper-local numeric keys and records only the value read through a descriptor', async () => {
  const local = Symbol('mapper-only');
  const child = flowChart('Read', (scope) => ({ seen: scope.$getArgs().input }), 'read').build();
  const chart = flowChart('Parent', (scope) => scope.$setValue('ticket', 'ready'), 'parent')
    .addSubFlowChartNext('map', child, 'Map', {
      inputMapper(parent) {
        Reflect.set(parent, '10', 'ten');
        Reflect.set(parent, '2', 'two');
        Reflect.set(parent, local, 'symbol');
        expect(Reflect.ownKeys(parent)).toEqual(['2', '10', 'ticket', local]);
        return { input: Object.getOwnPropertyDescriptor(parent, 'ticket')?.get?.() };
      },
      outputMapper: (value) => value,
    })
    .build();
  const run = new FlowChartExecutor(chart);
  run.setReadTracking('full');

  await run.run();
  const snapshot = run.getSnapshot();
  expect(snapshot.sharedState).toEqual({ ticket: 'ready', seen: 'ready' });
  const mount = snapshot.commitLog.find(({ stageId }) => stageId === 'map');
  expect(mount).toBeDefined();
  expect(keysReadFromExecutionTree(snapshot.executionTree).lookup(mount!.runtimeStageId)).toEqual(['ticket']);
});

describe('settled child mapper view', () => {
  function executor(outputMapper: (view: Record<string, unknown>) => { selected: number }) {
    const child = flowChart('Read', (scope) => scope.$setValue('amount', 4), 'read').build();
    const chart = flowChart('Parent', (scope) => scope.$setValue('selected', 1), 'parent')
      .setLogger(quiet)
      .addSubFlowChartNext('lookup', child, 'Lookup', settledMount({ outputMapper }, 'settled-scope'))
      .addFunction('After', (scope) => scope.$setValue('finished', true), 'after')
      .build();
    return new FlowChartExecutor(chart);
  }

  it('commits a descriptor read while the view is live and refuses it after close', async () => {
    let readAmount: (() => unknown) | undefined;
    const run = executor((view) => {
      expect(Reflect.has(view, 'amount')).toBe(true);
      expect(Reflect.has(view, 'absent')).toBe(false);
      expect(Object.getOwnPropertyDescriptor(view, 'absent')).toBeUndefined();
      readAmount = Object.getOwnPropertyDescriptor(view, 'amount')?.get;
      expect(readAmount?.()).toBe(4);
      return { selected: readAmount?.() as number };
    });

    await run.run();
    expect(run.getSnapshot().sharedState).toEqual({ selected: 4, finished: true });
    expect(() => readAmount?.()).toThrow('Native mount preparation value is unavailable or unsupported');
  });

  it.each([
    { kind: 'assignment', edit: (view: object) => Reflect.set(view, 'amount', 8) },
    { kind: 'deletion', edit: (view: object) => Reflect.deleteProperty(view, 'amount') },
    { kind: 'definition', edit: (view: object) => Reflect.defineProperty(view, 'amount', { value: 8 }) },
    { kind: 'prototype replacement', edit: (view: object) => Reflect.setPrototypeOf(view, null) },
    { kind: 'extension prevention', edit: (view: object) => Reflect.preventExtensions(view) },
  ])('refuses $kind and withholds the parent write even when the callback catches it', async ({ edit }) => {
    let refusal: unknown;
    const run = executor((view) => {
      try {
        edit(view);
      } catch (error) {
        refusal = error;
      }
      return { selected: 8 };
    });

    await expect(run.run()).rejects.toThrow('Native mount preparation value is unavailable or unsupported');
    expect(refusal).toBeInstanceOf(TypeError);
    expect(refusal).toHaveProperty('message', 'Native mount preparation value is unavailable or unsupported');
    expect(run.getSnapshot().sharedState).toEqual({ selected: 1 });
  });
});

describe('checked terminal nested mount', () => {
  function terminal(change: 'none' | 'mapper' | 'key' | 'prototype' | 'pausable' | 'choices', propagateBreak = true) {
    const admittedInput = vi.fn(() => ({ amount: 4 }));
    const replacement = vi.fn(() => ({ amount: 8 }));
    const childRan = vi.fn();
    const nestedOptions = { inputMapper: admittedInput, outputMapper: (value: { result: number }) => value };
    if (change === 'prototype') Object.setPrototypeOf(nestedOptions, { foreign: true });

    const nested = flowChart(
      'Nested',
      (scope) => {
        childRan();
        return { result: scope.$getArgs().amount };
      },
      'nested',
    );
    if (change === 'pausable') {
      nested.addPausableFunction('Wait', { execute: () => ({ pending: true }), resume: () => undefined }, 'wait');
    }
    const child = nested.build();
    const finalInput = vi.fn(() => ({}));
    const prepare = vi.fn(() => undefined);
    const final = flowChart('Final', prepare, 'prepare')
      .addSubFlowChartNext('join', child, 'Join', nestedOptions)
      .addFunction(
        'Complete',
        (scope) => {
          scope.$break();
          return { total: scope.$getValue('result') };
        },
        'complete',
      )
      .build();
    const pass = flowChart('Pass', () => ({ settled: true }), 'save').build();
    const chart = flowChart('Parent', () => undefined, 'parent')
      .setLogger(quiet)
      .addSubFlowChartNext('pass', pass, 'Pass', settledMount({ outputMapper: (value) => value }))
      .addDeciderFunction(
        'Route',
        () => {
          if (change === 'mapper') nestedOptions.inputMapper = replacement;
          if (change === 'key') Reflect.deleteProperty(nestedOptions, 'outputMapper');
          if (change === 'choices')
            Object.setPrototypeOf(chart.root.next!.next!.children!, Object.create(Array.prototype));
          return 'final';
        },
        'route',
      )
      .addFunctionBranch('other', 'Other', () => undefined)
      .addSubFlowChartBranch(
        'final',
        final,
        'Final',
        checkedTerminalMount({
          inputMapper: finalInput,
          outputMapper: (value) => value,
          propagateBreak,
        }),
      )
      .end()
      .build();
    return { run: new FlowChartExecutor(chart), finalInput, prepare, childRan, admittedInput, replacement };
  }

  it('dispatches the admitted mapper options and serves the nested result', async () => {
    const { run, finalInput, prepare, childRan, admittedInput } = terminal('none');
    await run.run();
    expect(finalInput).toHaveBeenCalledTimes(1);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(admittedInput).toHaveBeenCalledTimes(1);
    expect(childRan).toHaveBeenCalledTimes(1);
    expect(run.getSnapshot().sharedState).toEqual({ settled: true, total: 4 });
  });

  it.each(['mapper', 'key', 'choices'] as const)('refuses a change to %s before a child starts', async (change) => {
    const { run, finalInput, prepare, childRan, admittedInput, replacement } = terminal(change);
    await expect(run.run()).rejects.toThrow('Native mount settlement declaration unavailable');
    expect(finalInput).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
    expect(childRan).not.toHaveBeenCalled();
    expect(admittedInput).not.toHaveBeenCalled();
    expect(replacement).not.toHaveBeenCalled();
    expect(run.getSnapshot().sharedState).toEqual({ settled: true });
  });

  it.each(['prototype', 'pausable'] as const)('refuses a nested child with unsupported %s at build time', (change) => {
    expect(() => terminal(change)).toThrow('Native mount settlement declaration unavailable');
  });

  it('refuses a terminal mount that does not propagate its break', () => {
    expect(() => terminal('none', false)).toThrow('Native mount settlement declaration unavailable');
  });
});
