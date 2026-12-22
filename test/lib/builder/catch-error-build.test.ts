/**
 * `catchError({ into })` at build time: where it may be declared, what it leaves on the chart, and the refusals.
 *
 * The run-time half is `test/lib/engine/scenario/catch-error.test.ts`.
 */
import { describe, expect, it } from 'vitest';

import { describeChart, flowChart, FlowChartExecutor, flowChartSelector } from '../../../src/index.js';

type S = Record<string, unknown>;
const noop = () => undefined;
const catchError = { into: 'err' };
const sub = () => flowChart<S>('Inner', noop, 'inner').build();
const start = () => flowChart<S>('Seed', noop, 'seed');
const asked = { execute: noop, resume: noop };
const items = { items: () => [], branch: () => sub(), maxBranches: 2, into: 'rows' };

describe('where it may be declared', () => {
  const sites = {
    'the first step': () => flowChart<S>('Seed', noop, 'seed', { catchError }),
    'the modifier on a step': () => start().addFunction('Work', noop, 'work').catchError(catchError),
    'the modifier on a pausable step': () => start().addPausableFunction('Ask', asked, 'ask').catchError(catchError),
    'the modifier on a per-item step': () => start().addParallelForEach('Each', 'each', items).catchError(catchError),
    'the modifier on a linear mount': () => start().addSubFlowChartNext('pay', sub(), 'Pay').catchError(catchError),
    'a linear mount': () => start().addSubFlowChartNext('pay', sub(), 'Pay', { catchError }),
    'a lazy mount': () => start().addLazySubFlowChartNext('pay', sub, 'Pay', { catchError }),
    'a fork child mount': () => start().addSubFlowChart('pay', sub(), 'Pay', { catchError }),
    'a lazy fork child mount': () => start().addLazySubFlowChart('pay', sub, 'Pay', { catchError }),
    'a decider branch': () =>
      start()
        .addDeciderFunction('Pick', () => 'a', 'pick')
        .addFunctionBranch('a', 'A', noop, undefined, { catchError })
        .end(),
    'a pausable decider branch': () =>
      start()
        .addDeciderFunction('Pick', () => 'a', 'pick')
        .addPausableFunctionBranch('a', 'A', asked, undefined, { catchError })
        .end(),
    'a mount on a decider branch': () =>
      start()
        .addDeciderFunction('Pick', () => 'a', 'pick')
        .addSubFlowChartBranch('a', sub(), 'A', { catchError })
        .end(),
    'a mount on a selector branch': () =>
      start()
        .addSelectorFunction('Pick', () => ['a'], 'pick')
        .addSubFlowChartBranch('a', sub(), 'A', { catchError })
        .end(),
    'a lazy mount on a selector branch': () =>
      start()
        .addSelectorFunction('Pick', () => ['a'], 'pick')
        .addLazySubFlowChartBranch('a', sub, 'A', { catchError })
        .end(),
  };

  it.each(Object.entries(sites))('%s', (_name, build) => {
    const chart = build().build();
    const spec = JSON.stringify(chart.buildTimeStructure);
    expect(spec.match(/"catchError":\{"into":"err"\}/g)).toHaveLength(1);
  });

  it('keeps its own frozen copy of the rule', () => {
    const rule = { into: 'err' };
    const chart = start().addFunction('Work', noop, 'work').catchError(rule).build();
    rule.into = 'other';
    expect(chart.root.next!.catchError).toEqual({ into: 'err' });
    expect(Object.isFrozen(chart.root.next!.catchError)).toBe(true);
    expect(chart.buildTimeStructure.next!.catchError).toEqual({ into: 'err' });
  });

  it('survives being mounted in another chart', () => {
    const child = start().addFunction('Work', noop, 'work').catchError(catchError).build();
    const chart = flowChart<S>('Top', noop, 'top').addSubFlowChartNext('mount', child, 'Mount').build();
    expect(chart.subflows!.mount!.root.next!.catchError).toEqual({ into: 'err' });
  });

  it('is said in the description of the chart', () => {
    expect(describeChart(start().addFunction('Work', noop, 'work').catchError(catchError).build())).toContain(
      'An error is kept in `err`, and the run goes on.',
    );
  });

  it('leaves no key on a chart that does not use it', () => {
    const chart = start().addFunction('Work', noop, 'work').build();
    expect(JSON.stringify(chart.buildTimeStructure)).not.toContain('catchError');
    expect(Object.prototype.hasOwnProperty.call(chart.root.next, 'catchError')).toBe(false);
  });
});

describe('where it is refused, and why', () => {
  const options = { catchError } as object;
  const refused: Record<string, [() => unknown, RegExp]> = {
    'a decider': [
      () => start().addDeciderFunction('Pick', () => 'a', 'pick', undefined, options),
      /a decider cannot have catchError.*step before it/,
    ],
    'a selector': [
      () => start().addSelectorFunction('Pick', () => ['a'], 'pick', undefined, options),
      /a selector cannot have catchError.*step before it/,
    ],
    'a chart that starts with a selector': [
      () => flowChartSelector<S>('Pick', () => ['a'], 'pick', options),
      /a selector cannot have catchError/,
    ],
    'a function on a selector branch': [
      () =>
        start()
          .addSelectorFunction('Pick', () => ['a'], 'pick')
          .addFunctionBranch('a', 'A', noop, undefined, options),
      /runs as a parallel branch cannot have catchError.*mount/,
    ],
    'a function in a list': [
      () => start().addListOfFunction([{ id: 'a', name: 'A', fn: noop, ...options }]),
      /runs as a parallel branch cannot have catchError.*mount/,
    ],
    'the modifier after a fork child mount': [
      () => start().addSubFlowChart('pay', sub(), 'Pay').catchError(catchError),
      /would land on 'Seed'.*mount's own options/,
    ],
    'the modifier after a list': [
      () =>
        start()
          .addListOfFunction([{ id: 'a', name: 'A', fn: noop }])
          .catchError(catchError),
      /would land on 'Seed'/,
    ],
    'the modifier after a decider': [
      () =>
        start()
          .addDeciderFunction('Pick', () => 'a', 'pick')
          .addFunctionBranch('a', 'A', noop)
          .end()
          .catchError(catchError),
      /a decider cannot have catchError/,
    ],
    'the modifier after a selector': [
      () =>
        start()
          .addSelectorFunction('Pick', () => ['a'], 'pick')
          .addFunctionBranch('a', 'A', noop)
          .end()
          .catchError(catchError),
      /a selector cannot have catchError/,
    ],
    'a second rule': [
      () => start().addFunction('Work', noop, 'work').catchError(catchError).catchError({ into: 'other' }),
      /already declared at 'Work' \(into 'err'\)/,
    ],
    'an option and the modifier': [
      () => start().addSubFlowChartNext('pay', sub(), 'Pay', { catchError }).catchError({ into: 'other' }),
      /already declared/,
    ],
    'no key': [() => start().catchError({} as never), /needs into/],
    'an empty key': [() => start().catchError({ into: '' }), /needs into/],
    'a key that is no string': [() => start().catchError({ into: 7 as never }), /needs into/],
    'no rule': [() => start().catchError(null as never), /needs into/],
    'a key no state may have': [() => start().catchError({ into: '__proto__' }), /no state key may have that name/],
  };

  it.each(Object.entries(refused))('%s', (_name, [build, message]) => {
    expect(build).toThrow(message);
  });
});

describe('on a node a step returns at run time', () => {
  const runReturning = async (node: object) => {
    const returned = { id: 'returned', name: 'Returned', next: node };
    const chart = flowChart<S>('Seed', () => returned as never, 'seed').build();
    const executor = new FlowChartExecutor(chart);
    await executor.run();
    return executor.getSnapshot().sharedState as S;
  };
  const boom = () => {
    throw new Error('down');
  };

  it('is kept as on a built step', async () => {
    const state = await runReturning({ id: 'late', name: 'Late', fn: boom, catchError });
    expect(state.err).toMatchObject({ message: 'down', stageId: 'late' });
  });

  it.each([
    ['a bad key', { id: 'late', name: 'Late', fn: boom, catchError: { into: '' } }, /needs into/],
    [
      'a function that runs side by side',
      { id: 'late', name: 'Late', children: [{ id: 'a', name: 'A', fn: boom, catchError }] },
      /parallel branch/,
    ],
    [
      'a decider',
      { id: 'late', name: 'Late', deciderFn: true, fn: () => 'a', children: [], catchError },
      /a decider cannot/,
    ],
    [
      'a selector',
      { id: 'late', name: 'Late', selectorFn: true, fn: () => ['a'], children: [], catchError },
      /a selector cannot/,
    ],
  ])('refuses %s', async (_name, node, message) => {
    await expect(runReturning(node)).rejects.toThrow(message);
  });

  it('refuses it on the returned node itself, which is the step that returned it', async () => {
    const returned = { id: 'returned', name: 'Returned', next: { id: 'late', name: 'Late', fn: noop }, catchError };
    const chart = flowChart<S>('Seed', () => returned as never, 'seed').build();
    await expect(new FlowChartExecutor(chart).run()).rejects.toThrow(/'returned'.*Declare it on that step/);
  });
});
