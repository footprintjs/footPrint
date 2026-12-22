/**
 * Scenario — what a mount's `outputMapper` is handed, and what becomes of the value it returns.
 *
 * It is handed what `run()` gives for the child chart alone. A chart that gives nothing hands over its final state.
 */
import { inspect } from 'node:util';
import { runInNewContext } from 'node:vm';

import { commitValueAt } from 'foottrace';

import { type RedactionPolicy, flowChart, FlowChartExecutor } from '../../../../src';

type Loose = Record<string, any>;
type Chart = ReturnType<ReturnType<typeof flowChart>['build']>;

const seed = () =>
  flowChart(
    'Seed',
    (scope: Loose) => {
      scope.x = 7;
    },
    'seed',
  );
const nothing = () => undefined;
const leaf = { id: 'a', name: 'A', fn: (() => 'ra') as never };

/** What the mapper of a mount of `child` is handed. */
async function handed(child: Chart): Promise<unknown> {
  const mapper = vi.fn(() => ({}));
  const chart = flowChart('Parent', nothing, 'parent').addSubFlowChartNext('m', child, 'M', { outputMapper: mapper });
  await new FlowChartExecutor(chart.build()).run();
  expect(mapper).toHaveBeenCalledOnce();
  return (mapper.mock.calls as unknown[][])[0][0];
}

describe('what an outputMapper is handed', () => {
  it.each<[string, () => unknown]>([
    ['whose last stage returns nothing', () => seed().build()],
    [
      'whose last stage returns null',
      () =>
        seed()
          .addFunction('Last', () => null, 'last')
          .build(),
    ],
    [
      'where only an earlier stage returned a value',
      () =>
        seed()
          .addFunction('Early', () => 'early', 'early')
          .addFunction('Last', nothing, 'last')
          .build(),
    ],
    [
      'with an empty stage after a fork',
      () => seed().addListOfFunction([leaf]).addFunction('Join', nothing, 'join').build(),
    ],
    [
      'whose last branch returns nothing',
      () =>
        seed()
          .addDeciderFunction('Route', () => 'a', 'route')
          .addFunctionBranch('a', 'A', nothing as never)
          .setDefault('a')
          .end()
          .build(),
    ],
    [
      'that stopped with $break',
      () =>
        seed()
          .addFunction('Stop', (scope: Loose) => scope.$break('done'), 'stop')
          .addListOfFunction([leaf])
          .build(),
    ],
  ])('the final state of a chart %s', async (_name, build) => {
    expect(await handed(build() as Chart)).toEqual({ x: 7 });
    expect((await new FlowChartExecutor(build() as Chart).run()) ?? undefined).toBeUndefined();
  });

  it.each<[string, () => unknown, unknown]>([
    [
      'the value its last stage returned',
      () =>
        seed()
          .addFunction('Last', () => 0, 'last')
          .build(),
      0,
    ],
    [
      'the table of its branches, when it ends with a fork',
      () => seed().addListOfFunction([leaf]).build(),
      { 'm/a': { id: 'm/a', result: 'ra', isError: false } },
    ],
    [
      'the same table, when it ends with a selector',
      () =>
        seed()
          .addSelectorFunction('Pick', () => ['a'], 'pick')
          .addFunctionBranch('a', 'A', leaf.fn)
          .end()
          .build(),
      { 'm/a': { id: 'm/a', result: 'ra', isError: false } },
    ],
    [
      'an empty table, when the selector picked nothing',
      () =>
        seed()
          .addSelectorFunction('Pick', () => [], 'pick')
          .addFunctionBranch('a', 'A', leaf.fn)
          .end()
          .build(),
      {},
    ],
    [
      'the list of results, when it ends with a parallelForEach',
      () =>
        seed()
          .addParallelForEach('Each', 'each', {
            items: () => [1, 2],
            branch: (item: unknown) => flowChart('B', () => item, 'b').build(),
            maxBranches: 2,
            into: 'out',
          } as never)
          .build(),
      [1, 2],
    ],
  ])('%s', async (_name, build, expected) => {
    expect(await handed(build() as Chart)).toEqual(expected);
  });
});

/** Run a mount whose mapper returns `output`, in a parent whose `box` holds `before`. */
async function run(
  before: unknown,
  output: (out: Loose) => Loose,
  commitValues: 'full' | 'delta',
  prepare?: (executor: FlowChartExecutor) => void,
  child: Chart = seed().build(),
): Promise<FlowChartExecutor> {
  const chart = flowChart(
    'Parent',
    (scope: Loose) => {
      if (before !== undefined) scope.box = before;
    },
    'parent',
  )
    .addSubFlowChartNext('m', child, 'M', { outputMapper: output })
    .build();
  const executor = new FlowChartExecutor(chart, { commitValues });
  prepare?.(executor);
  await executor.run();
  return executor;
}

/** What `box` holds after it. The log must fold to the same value. */
async function merged(...args: Parameters<typeof run>): Promise<Loose> {
  const { sharedState, commitLog } = (await run(...args)).getSnapshot();
  const { box } = sharedState as Loose;
  expect(commitValueAt(commitLog, commitLog.length - 1, 'box')).toEqual(box);
  return { box };
}

describe.each(['full', 'delta'] as const)('what becomes of the value it returns (%s log)', (mode) => {
  const values = {
    'a Date': () => new Date(5),
    'a Map': () => new Map([['k', 1]]),
    'a Set': () => new Set([1]),
    'a RegExp': () => /x/g,
    'a typed array': () => new Uint8Array([1, 2]),
  };

  it.each(Object.entries(values))('%s that is a field of an object is kept whole', async (_name, make) => {
    const output = () => ({ box: { value: make(), other: 1 } });
    for (const before of [undefined, { value: { old: 1 }, stays: 2 }, { value: make(), stays: 2 }]) {
      const { box } = await merged(before, output, mode);
      expect(box).toEqual({ ...(before && { stays: 2 }), value: make(), other: 1 });
    }
  });

  it.each<[string, unknown]>([
    ['a list', [1, 2]],
    ['a Date', new Date(5)],
    ['a Map', new Map([['k', 1]])],
    ['a text', 'before'],
  ])('an object replaces %s that has no fields to merge into', async (_name, before) => {
    const { box } = await merged(before, () => ({ box: { label: 'new', nested: { a: 1 } } }), mode);
    expect(JSON.parse(JSON.stringify(box))).toEqual({ label: 'new', nested: { a: 1 } });
  });

  it.each<[string, RedactionPolicy]>([
    ['a key inside the object', { keys: ['box.ssn'] }],
    ['a field of the object', { fields: { box: ['ssn'] } }],
    ['the whole object', { keys: ['box'] }],
    ['a pattern', { patterns: [/^box\.ssn$/] }],
    ['a pattern of the name alone', { patterns: [/ssn/] }],
  ])('a redaction rule for %s holds, whatever the object replaces', async (_name, policy) => {
    const seen: unknown[] = [];
    for (const before of [undefined, { other: 1 }, [1, 2], new Date(5), 'before']) {
      const executor = await run(
        before,
        () => ({ box: { ssn: 'SECRET-123' } }),
        mode,
        (it) => {
          it.setRedactionPolicy(policy);
          it.attachScopeRecorder({
            id: 'seen',
            onCommit: ({ mutations }) => {
              seen.push(mutations);
            },
          });
        },
      );
      const served = {
        log: executor.getSnapshot().commitLog,
        state: executor.getSnapshot({ redact: true }).sharedState,
      };
      expect(JSON.stringify([served, seen])).not.toContain('SECRET-123');
      expect((executor.getSnapshot().sharedState as Loose).box.ssn).toBe('SECRET-123');
    }
  });

  it.each<[string, (record: unknown) => unknown]>([
    ['a Map', (record) => new Map([['r', record]])],
    ['a Set', (record) => new Set([record])],
  ])('a record with a hidden field stays hidden inside %s', async (_name, wrap) => {
    const child = flowChart(
      'C',
      (scope: Loose) => {
        scope.person = { ssn: 'SECRET-123' };
      },
      'c',
    ).build();
    const chart = flowChart('Parent', nothing, 'parent')
      .addSubFlowChartNext('m', child, 'M', {
        outputMapper: (out: Loose) => ({ box: { at: wrap(out.person) }, top: wrap(out.person) }),
      })
      .build();
    const executor = new FlowChartExecutor(chart, { commitValues: mode });
    executor.setRedactionPolicy({ fields: { person: ['ssn'] } });
    await executor.run();
    const served = [executor.getSnapshot().commitLog, executor.getSnapshot({ redact: true }).sharedState];
    expect(inspect(served, { depth: null })).not.toContain('SECRET-123');
    expect(inspect(executor.getSnapshot().sharedState, { depth: null })).toContain('SECRET-123');
  });

  it('an empty object changes nothing, also over a list', async () => {
    expect((await merged([1, 2], () => ({ box: {} }), mode)).box).toEqual([1, 2]);
  });

  it('fields still merge into the object that is there', async () => {
    const { box } = await merged({ a: 1, in: { b: 1 } }, () => ({ box: { c: 1, in: { d: 1 } } }), mode);
    expect(box).toEqual({ a: 1, c: 1, in: { b: 1, d: 1 } });
  });

  // Jest and `vm` contexts: `structuredClone` is the outer realm's, so committed objects have its prototype.
  it('fields still merge when committed objects come from another realm', async () => {
    const parse = runInNewContext('(text) => JSON.parse(text)') as (text: string) => unknown;
    const clone = vi.fn((value: unknown) => (value === undefined ? value : parse(JSON.stringify(value))));
    vi.stubGlobal('structuredClone', clone);
    try {
      const child = flowChart(
        'C',
        (scope: Loose) => {
          scope.r = { d: 1 };
        },
        'c',
      ).build();
      const output = (out: Loose) => ({ box: { c: 1, in: out.r } });
      const { box } = await merged({ a: 1, in: { b: 1 } }, output, mode, undefined, child);
      expect(clone).toHaveBeenCalled();
      expect(JSON.stringify(box)).toBe('{"a":1,"in":{"b":1,"d":1},"c":1}');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
