import { RecordFrame } from 'foottrace/write';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { flowChart, FlowChartExecutor } from '../../../src/index.js';
import { declareMountSuccessor } from '../../../src/lib/memory/declaredMountSuccessor.js';
import type { MountNode } from '../../../src/lib/memory/nativeMountPort.js';
import { declareCheckedFunctionBranches } from '../../../src/lib/memory/nativeMountSettlement.js';
import { settledMount } from '../../../src/mount-settlement.js';

const previous = Object.getOwnPropertyDescriptor(RecordFrame.prototype, 'observeCommit');
let installs: number;
beforeEach(() => {
  installs = 0;
  Object.defineProperty(RecordFrame.prototype, 'observeCommit', {
    configurable: true,
    value(this: RecordFrame) {
      let generation: symbol | undefined;
      return {
        commit: (stamp: Parameters<RecordFrame['commit']>[0]) => {
          this.commit(stamp);
          generation = Symbol('synthetic writer observation');
          installs++;
        },
        take: () => ({ kind: 'landed', generation }),
        dispose() {},
      };
    },
  });
});
afterEach(() => {
  if (previous) Object.defineProperty(RecordFrame.prototype, 'observeCommit', previous);
  else Reflect.deleteProperty(RecordFrame.prototype, 'observeCommit');
});

function mountedBranch(mode: 'normal' | 'loop' | 'unknown' | 'late' = 'normal') {
  const seen: string[] = [];
  const child = flowChart(
    'Child',
    (scope) => {
      seen.push('child');
      return scope.$getArgs();
    },
    'child',
  ).build();
  const offer = settledMount({
    inputMapper: (parent) => ({ pass: Number((parent as { pass: unknown }).pass) + 1 }),
    outputMapper: (value) => {
      seen.push('mapper');
      return value;
    },
  });
  declareCheckedFunctionBranches(offer);
  const chart = flowChart(
    'Prior',
    (scope) => {
      scope.pass = 0;
    },
    'prior',
  )
    .addSubFlowChartNext('pass', child, 'Pass', offer)
    .addDeciderFunction(
      'Route',
      async (scope) => {
        seen.push('route');
        if (mode === 'unknown') return 'unavailable';
        return mode === 'normal' && scope.pass === 2 ? 'final' : 'continue';
      },
      'route',
    )
    .addFunctionBranch(
      'continue',
      'Continue',
      (scope) => {
        seen.push('continue');
        scope.continued = true;
        if (mode === 'late') next.next = { id: 'pass', name: 'replacement', isLoopRef: true };
      },
      undefined,
      { loopTo: 'pass' },
    )
    .addFunctionBranch('final', 'Final', () => {
      seen.push('final');
      return 'answer';
    })
    .end()
    .build();
  const route = chart.root.next?.next;
  const next = route?.children?.[0];
  const final = route?.children?.[1];
  if (!route || !next || !final) throw new Error('expected native branches');
  return { chart, route, next, final, seen };
}

it('uses the native loop once and executes the authorized terminal branch once', async () => {
  const { chart, seen } = mountedBranch();
  const executor = new FlowChartExecutor(chart);
  await expect(executor.run()).resolves.toBe('answer');
  expect(installs).toBe(2);
  expect(seen).toEqual(['child', 'mapper', 'route', 'continue', 'child', 'mapper', 'route', 'final']);
  expect(executor.getSnapshot().sharedState).toMatchObject({ pass: 2, continued: true });
});

it('counts the existing loop limit on the original mount and keeps the last pair', async () => {
  const { chart, seen } = mountedBranch('loop');
  const executor = new FlowChartExecutor(chart);
  await expect(executor.run({ maxIterations: 1 })).rejects.toThrow('Maximum loop iterations (1)');
  expect(installs).toBe(2);
  expect(seen).toEqual(['child', 'mapper', 'route', 'continue', 'child', 'mapper', 'route', 'continue']);
});

it('checks an observer withdrawal at actual branch entry without evaluating the getter', async () => {
  const { chart, next, seen } = mountedBranch();
  const executor = new FlowChartExecutor(chart);
  let reads = 0;
  executor.attachCombinedRecorder({
    id: 'observer',
    onDecision() {
      Object.defineProperty(next, 'id', {
        get() {
          reads++;
          return 'continue';
        },
        configurable: true,
      });
    },
  });
  await expect(executor.run()).rejects.toThrow('declaration unavailable');
  expect(installs).toBe(1);
  expect(reads).toBe(0);
  expect(seen).toEqual(['child', 'mapper', 'route']);
});

it.each(['constructor', 'run'] as const)('refuses a selected descriptor at %s preflight', async (when) => {
  const { chart, route, seen } = mountedBranch();
  let reads = 0;
  const poison = () =>
    Object.defineProperty(route, 'children', {
      get() {
        reads++;
        return [];
      },
      configurable: true,
    });
  if (when === 'constructor') {
    poison();
    expect(() => new FlowChartExecutor(chart)).toThrow('declaration unavailable');
  } else {
    const executor = new FlowChartExecutor(chart);
    poison();
    await expect(executor.run()).rejects.toThrow('declaration unavailable');
  }
  expect(installs).toBe(0);
  expect(reads).toBe(0);
  expect(seen).toEqual([]);
});

it('refuses unknown decision intent with the prior native install intact', async () => {
  const { chart, seen } = mountedBranch('unknown');
  const executor = new FlowChartExecutor(chart);
  await expect(executor.run()).rejects.toThrow('declaration unavailable');
  expect(installs).toBe(1);
  expect(seen).toEqual(['child', 'mapper', 'route']);
  expect(executor.getSnapshot().sharedState.pass).toBe(1);
});

it('keeps the ordinary root accessor read at its prior native call sites', async () => {
  settledMount({ outputMapper: () => ({}) });
  const chart = flowChart('Ordinary', () => 'ordinary', 'ordinary').build();
  const root = chart.root;
  let reads = 0;
  Object.defineProperty(chart, 'root', {
    get() {
      reads++;
      return root;
    },
  });
  await expect(new FlowChartExecutor(chart).run()).resolves.toBe('ordinary');
  expect(reads).toBe(2);
});

it('takes a checked linear successor once', async () => {
  const child = flowChart('Child', () => ({ value: 2 }), 'child').build();
  const offer = settledMount({ outputMapper: (value) => value });
  declareCheckedFunctionBranches(offer);
  const chart = flowChart(
    'Start',
    (scope) => {
      scope.value = 1;
    },
    'start',
  )
    .addSubFlowChartNext('pass', child, 'Pass', offer)
    .addFunction('Finish', (scope) => scope.value, 'finish')
    .build();
  await expect(new FlowChartExecutor(chart).run()).resolves.toBe(2);
  expect(installs).toBe(1);
});

it('retains the already committed Continue after withdrawal of its loop edge', async () => {
  const { chart, seen } = mountedBranch('late');
  const executor = new FlowChartExecutor(chart);
  await expect(executor.run()).rejects.toThrow('declaration unavailable');
  expect(installs).toBe(1);
  expect(seen).toEqual(['child', 'mapper', 'route', 'continue']);
  expect(executor.getSnapshot().sharedState).toMatchObject({ pass: 1, continued: true });
});

it('rejects a checked declaration with an unrecognized terminal choice', () => {
  const child = flowChart('Child', () => ({}), 'child').build();
  const offer = settledMount({ outputMapper: (value) => value });
  declareCheckedFunctionBranches(offer);
  const builder = flowChart('Start', () => undefined, 'start')
    .addSubFlowChartNext('pass', child, 'Pass', offer)
    .addDeciderFunction('Decision', () => 'other', 'decision')
    .addFunctionBranch('continue', 'Continue', () => undefined, undefined, { loopTo: 'pass' })
    .addFunctionBranch('other', 'Unknown', () => undefined)
    .end();
  expect(() => builder.build()).toThrow('declaration unavailable');
  expect(installs).toBe(0);
});

it.each([
  'inherited stage',
  'accessor',
  'missing id',
  'missing callable',
  'dynamic selector',
  'missing Continue edge',
  'wrong loop target',
  'ambiguous choices',
  'missing branch',
] as const)('refuses %s during native successor sealing without running stage values', (mode) => {
  const calls = { count: 0 };
  const execute = () => {
    calls.count++;
  };
  const continuing: MountNode = { id: 'continue', name: 'Continue', fn: execute };
  const final: MountNode = { id: 'final', name: 'Final', fn: execute };
  const loop: MountNode = { id: 'pass', name: 'Pass', isLoopRef: true };
  continuing.next = loop;
  const route: MountNode = { id: 'route', name: 'Route', deciderFn: true, fn: execute, children: [continuing, final] };
  const mount: MountNode = { id: 'pass', name: 'Pass', next: route };
  const root: MountNode = { id: 'root', name: 'Root', next: mount };
  const alter = {
    'inherited stage': () => Object.setPrototypeOf(final, { fn: execute }),
    accessor: () => Object.defineProperty(final, 'fn', { get: execute }),
    'missing id': () => Reflect.deleteProperty(final, 'id'),
    'missing callable': () => Reflect.deleteProperty(final, 'fn'),
    'dynamic selector': () => {
      final.nextNodeSelector = execute;
    },
    'missing Continue edge': () => Reflect.deleteProperty(continuing, 'next'),
    'wrong loop target': () => {
      loop.id = 'other';
    },
    'ambiguous choices': () => {
      route.children = [continuing, continuing];
    },
    'missing branch': () => {
      route.children = [continuing];
    },
  };
  alter[mode]();
  expect(() => declareMountSuccessor(root, root, mount, route, { root, stageMap: new Map() })).toThrow(
    'declaration unavailable',
  );
  expect(calls.count).toBe(0);
});
