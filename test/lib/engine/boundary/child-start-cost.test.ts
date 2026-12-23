/**
 * What a child run costs does not depend on the tables it did not write.
 *
 * A child (a sub-flow mount, an item of a batch, a lazy chart) finds stage functions and definitions in the tables of
 * its parent. It used to copy them. In a batch every item has entries there, so every item copied an entry for every
 * other item, and the work grew with the square of the items.
 *
 * COUNTED, never timed: the entries put into native maps, which is what copying a table does, and the reads of native
 * maps, which is what looking through one table after another would do. The measure is what one MORE child costs, at one
 * size and at twice that size: the two must be equal. Copying made the second one larger in every shape below.
 */
import { describe, expect, it } from 'vitest';

import { type FlowChart, flowChart, FlowChartExecutor } from '../../../../src/index.js';

type S = Record<string, unknown>;
type Count = { put: number; read: number };
/** A chart with `n` child runs. `done` ends the counting early, for a shape whose later steps are not what is asked. */
type Shape = (n: number, done: () => void) => FlowChart;

const nothing = () => {
  /* nothing */
};

/** The work of one run of `shape(n)` on native maps. Nothing here waits for a timer, so nothing else runs in between. */
async function workOf(shape: Shape, n: number): Promise<Count> {
  const executor = new FlowChartExecutor(shape(n, () => stop()));
  const count: Count = { put: 0, read: 0 };
  const { set, get } = Map.prototype;
  const stop = () => Object.assign(Map.prototype, { set, get });
  Object.assign(Map.prototype, {
    set(this: Map<unknown, unknown>, key: unknown, value: unknown) {
      count.put++;
      return set.call(this, key, value);
    },
    get(this: Map<unknown, unknown>, key: unknown) {
      count.read++;
      return get.call(this, key);
    },
  });
  try {
    await executor.run();
  } finally {
    stop();
  }
  return count;
}

/** What each child costs between `n` children and twice as many. */
async function costOfOneMore(shape: Shape, n: number): Promise<Count> {
  const [few, many] = [await workOf(shape, n), await workOf(shape, 2 * n)];
  return { put: (many.put - few.put) / n, read: (many.read - few.read) / n };
}

const nested = (depth: number, deepest: () => void = nothing): FlowChart => {
  let chart = flowChart<S>('Leaf', deepest, 'leaf').build() as FlowChart;
  for (let i = 0; i < depth; i++) {
    const inside = chart;
    chart = flowChart<S>('Level', nothing, 'level')
      .addLazySubFlowChartNext('in', () => inside, 'In')
      .build() as FlowChart;
  }
  return chart;
};

const batch =
  (concurrency: number | undefined, item: () => FlowChart): Shape =>
  (n) =>
    flowChart<S>('Start', nothing, 'start')
      .addParallelForEach('Each', 'each', {
        items: () => Array.from({ length: n }, (_, i) => i),
        maxBranches: n,
        ...(concurrency !== undefined && { concurrency }),
        branch: item,
        into: 'out',
      })
      .build() as FlowChart;

const oneStage = () => flowChart<S>('Item', nothing, 'item').build() as FlowChart;

/** Passes of a loop over `body`, which starts one child on each pass. */
const passes = (
  body: (pass: number) => unknown,
  build: (plan: () => never) => ReturnType<typeof flowChart<S>>,
): Shape => {
  return (n) => {
    let pass = 0;
    return build(() => body(++pass) as never)
      .addDeciderFunction('Again', () => (pass < n ? 'again' : 'stop'), 'again-or-stop')
      .addFunctionBranch('again', 'Again', nothing)
      .loopTo('plan')
      .addFunctionBranch('stop', 'Stop', nothing)
      .end()
      .build() as FlowChart;
  };
};

/** Adding and starting take turns: each pass a stage returns a sub-flowchart of its own id, and it is mounted. */
const takingTurns = passes(
  (pass) => ({
    name: 'p',
    isSubflowRoot: true,
    subflowId: `turn-${pass}`,
    subflowDef: { root: oneStage().root, stageMap: new Map([[`function-${pass}`, nothing]]) },
  }),
  (plan) => flowChart<S>('Plan', plan, 'plan'),
);

/** A chart with `stages` stages that mounts the same child on each pass. */
const mountsInAChartOf = (stages: number): Shape =>
  passes(nothing, (plan) => {
    let builder = flowChart<S>('S', nothing, 's');
    for (let i = 1; i < stages; i++) builder = builder.addFunction(`S${i}`, nothing, `s${i}`);
    return builder.addFunction('Plan', plan, 'plan').addSubFlowChartNext('sf', oneStage(), 'Child');
  });

describe('one more child costs the same, however many came before', () => {
  it.each<[string, Shape]>([
    ['the items of a batch, all at once', batch(undefined, oneStage)],
    ['the items of a batch, three at a time', batch(3, oneStage)],
    ['the items of a batch that add entries of their own (three lazy charts deep)', batch(3, () => nested(3))],
    ['a loop in which adding an entry and starting a child take turns', takingTurns],
    // Counted until the deepest stage runs: on the way out each level also hands its results to the one above.
    ['a lazy chart in a lazy chart in a lazy chart …', (n, done) => nested(n, done)],
  ])('%s', async (_, shape) => {
    expect(await costOfOneMore(shape, 80)).toEqual(await costOfOneMore(shape, 40));
  });

  it('…and however many stages the chart has that mounts it', async () => {
    expect(await costOfOneMore(mountsInAChartOf(500), 10)).toEqual(await costOfOneMore(mountsInAChartOf(5), 10));
  });
});
