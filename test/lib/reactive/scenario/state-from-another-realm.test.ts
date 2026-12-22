/**
 * Scenario — committed state whose objects come from another realm.
 *
 * Under Jest, and in any `vm` context, `structuredClone` is the outer realm's: committed objects have that
 * realm's `Object.prototype`. A nested write to one must still be recorded.
 */
import { runInNewContext } from 'node:vm';

import { commitValueAt } from 'foottrace';

import { flowChart, FlowChartExecutor } from '../../../../src';

type Loose = Record<string, any>;

const parse = runInNewContext('(text) => JSON.parse(text)') as (text: string) => unknown;

describe.each(['full', 'delta'] as const)('state from another realm (%s log)', (commitValues) => {
  afterEach(() => vi.unstubAllGlobals());

  it.each<[string, (scope: Loose) => void, unknown]>([
    ['a field', (scope) => (scope.box.n = 2), { in: { a: 1 }, list: [{ a: 1 }], n: 2 }],
    ['a deeper field', (scope) => (scope.box.in.a = 2), { in: { a: 2 }, list: [{ a: 1 }] }],
    ['a deleted field', (scope) => delete scope.box.in, { list: [{ a: 1 }] }],
    ['a field of a list element', (scope) => (scope.box.list[0].a = 2), { in: { a: 1 }, list: [{ a: 2 }] }],
  ])('%s written by a later stage is in the log', async (_name, write, expected) => {
    const clone = vi.fn((value: unknown) => (value === undefined ? value : parse(JSON.stringify(value))));
    vi.stubGlobal('structuredClone', clone);
    const chart = flowChart(
      'One',
      (scope: Loose) => {
        scope.box = { in: { a: 1 }, list: [{ a: 1 }] };
      },
      'one',
    )
      .addFunction(
        'Two',
        (scope: Loose) => {
          write(scope);
        },
        'two',
      )
      .build();
    const executor = new FlowChartExecutor(chart, { commitValues });
    await executor.run();

    const { sharedState, commitLog } = executor.getSnapshot();
    expect(clone).toHaveBeenCalled();
    expect(commitLog.find((bundle) => bundle.stageId === 'two')?.trace).toHaveLength(1);
    expect(JSON.parse(JSON.stringify(commitValueAt(commitLog, commitLog.length - 1, 'box')))).toEqual(expected);
    expect(JSON.parse(JSON.stringify(sharedState?.box))).toEqual(expected);
  });
});
