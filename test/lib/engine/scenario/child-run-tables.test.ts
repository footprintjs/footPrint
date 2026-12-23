/**
 * What a child run sees of the tables of ids, and who sees what it adds.
 *
 * A run finds stage functions and sub-flow definitions by id in two tables. It adds to them while it runs: a stage
 * returns a sub-flowchart, a lazy chart is loaded, a batch makes one chart for each item. The rules, each checked on
 * both tables:
 *
 *   - the built chart never changes;
 *   - a child sees what its parent held when the child started, and nothing the parent adds after that;
 *   - nothing a child adds reaches its parent or a sibling, so two children can use one id for different charts.
 *
 * Every test here but the last block passes with the tables copied for each child too (16.0.0): these are the rules
 * the copy was there for.
 */
import { describe, expect, it } from 'vitest';

import { type FlowChart, flowChart, FlowChartExecutor } from '../../../../src/index.js';

type S = Record<string, unknown>;
type Log = string[];
const nothing = () => {
  /* nothing */
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

const oneStage = (label: string, log: Log) =>
  flowChart<S>(
    label,
    () => {
      log.push(label);
    },
    'only',
  ).build();

/**
 * A stage that adds two entries to the tables of the run it is in: the definition `id`, and the stage function
 * `id:fn`. It returns a sub-flowchart, so the definition is also mounted there and then, which logs `label`.
 */
const adds = (id: string, label: string, log: Log) => () =>
  ({
    name: 'adds',
    isSubflowRoot: true,
    subflowId: id,
    subflowDef: {
      root: oneStage(label, log).root,
      stageMap: new Map([
        [
          `${id}:fn`,
          () => {
            log.push(`${label}, function`);
          },
        ],
      ]),
    },
  } as never);

/**
 * A stage that asks the tables of the run it is in for both. What is found runs and logs its label. What is not found
 * fails its branch of the fork, which goes on without it.
 */
const asks = (id: string) => () =>
  ({
    name: 'asks',
    id: 'asks',
    children: [
      { name: 'by-definition', id: 'by-definition', isSubflowRoot: true, subflowId: id },
      { name: `${id}:fn`, id: `${id}:fn` },
    ],
  } as never);

/** The ids a built chart holds, in both tables. */
const idsOf = (chart: FlowChart) => [[...chart.stageMap.keys()], Object.keys(chart.subflows ?? {})];

describe('the tables of a child run', () => {
  it('a child finds what its parent added before it started, at any depth', async () => {
    const log: Log = [];
    const deepest = flowChart<S>('Ask', asks('tool'), 'ask').build();
    const middle = flowChart<S>('Middle', nothing, 'middle').addSubFlowChartNext('sf-deepest', deepest, 'D').build();
    const chart = flowChart<S>('Add', adds('tool', 'tool', log), 'add')
      .addSubFlowChartNext('sf-middle', middle, 'M')
      .build();
    await new FlowChartExecutor(chart).run();
    expect(log).toEqual(['tool', 'tool', 'tool, function']);
  });

  it('a child does not find what its parent added after it started; the parent does', async () => {
    const log: Log = [];
    let added!: () => void;
    const late = new Promise<void>((resolve) => (added = resolve));
    const child = flowChart<S>('Wait', () => late, 'wait')
      .addFunction('Ask', asks('late'), 'ask')
      .addFunction(
        'Asked',
        () => {
          log.push('child asked');
        },
        'asked',
      )
      .build();
    const chart = flowChart<S>('Start', nothing, 'start')
      .addSubFlowChart('sf-child', child, 'Child')
      .addListOfFunction([{ id: 'add', name: 'Add', fn: adds('late', 'late', log) }])
      .addFunction('Ask', asks('late'), 'ask-after')
      .build();
    const executor = new FlowChartExecutor(chart);
    executor.attachFlowRecorder({ id: 'late', onSubflowRegistered: () => added() });
    await executor.run();
    // `late` is mounted where it was added; the child asked and found nothing; the parent asked and found both.
    expect([...log].sort()).toEqual(['child asked', 'late', 'late', 'late, function']);
    expect(log.indexOf('late, function')).toBeGreaterThan(log.indexOf('child asked'));
  });

  it('what a child added is gone for its parent, and the parent can add the same id as its own', async () => {
    const log: Log = [];
    const child = flowChart<S>('Add', adds('x', 'the child’s', log), 'add')
      .addFunction('Ask', asks('x'), 'ask')
      .build();
    const chart = flowChart<S>('Start', nothing, 'start')
      .addSubFlowChartNext('sf-child', child, 'Child')
      .addFunction('Ask', asks('x'), 'ask-1')
      .addFunction(
        'Asked',
        () => {
          log.push('parent asked');
        },
        'asked',
      )
      .addFunction('Add', adds('x', 'the parent’s', log), 'add')
      .addFunction('Ask again', asks('x'), 'ask-2')
      .build();
    const executor = new FlowChartExecutor(chart);
    let registered = 0;
    executor.attachFlowRecorder({
      id: 'registered',
      onSubflowRegistered: () => {
        registered++;
      },
    });
    await executor.run();
    expect(log).toEqual([
      ...['the child’s', 'the child’s', 'the child’s, function'],
      'parent asked',
      ...['the parent’s', 'the parent’s', 'the parent’s, function'],
    ]);
    expect(registered).toBe(2); // the parent’s is a first registration in ITS table
  });

  it.each([
    ['one after the other', 1],
    ['at the same time', undefined],
  ])('two items use one id for different charts (%s)', async (_, concurrency) => {
    const logs: Log[] = [[], [], []];
    const chart = flowChart<S>('Start', nothing, 'start')
      .addParallelForEach('Each', 'each', {
        items: () => [0, 1, 2],
        maxBranches: 3,
        ...(concurrency !== undefined && { concurrency }),
        branch: (item) =>
          flowChart<S>('Add', adds('same', `item ${item as number}`, logs[item as number]), 'add')
            .addFunction('Wait', tick, 'wait') // every item has added its own by now
            .addFunction('Ask', asks('same'), 'ask')
            .build(),
        into: 'out',
      })
      .build();
    await new FlowChartExecutor(chart).run();
    expect(logs).toEqual([0, 1, 2].map((i) => [`item ${i}`, `item ${i}`, `item ${i}, function`]));
  });

  it('batches and lazy charts inside one another resolve their own ids, and the built chart is as it was', async () => {
    // Two items, each a lazy chart, each with two items of its own, each with a lazy chart again.
    const build = (log: Log) => {
      const leaf = (at: string) =>
        flowChart<S>(
          'Leaf',
          () => {
            log.push(at);
          },
          'leaf',
        ).build();
      const lazy = (at: string, chart: () => FlowChart) =>
        flowChart<S>('Open', nothing, 'open').addLazySubFlowChartNext('sf', chart, at).build();
      const batch = (at: string, inside: (at: string) => FlowChart) =>
        flowChart<S>('Start', nothing, 'start')
          .addParallelForEach('Each', 'each', {
            items: () => [0, 1],
            maxBranches: 2,
            branch: (item) => inside(`${at}.${item as number}`),
            into: 'out',
          })
          .build();
      const inner = (at: string) => batch(at, (a) => lazy(a, () => leaf(a)));
      return batch('top', (at) => lazy(at, () => inner(at)));
    };
    const log: Log = [];
    const chart = build(log);
    const before = idsOf(chart);
    await Promise.all([new FlowChartExecutor(chart).run(), new FlowChartExecutor(chart).run()]);
    const once = ['top.0.0', 'top.0.1', 'top.1.0', 'top.1.1'];
    expect([...log].sort()).toEqual([...once, ...once].sort());
    expect(idsOf(chart)).toEqual(before);
  });

  it('a chart changed while it runs: the run goes on with the tables it started with', async () => {
    const log: Log = [];
    const chart = flowChart<S>(
      'Start',
      () => {
        // Not something to do. A run that read the chart's own tables live would find neither below.
        delete (chart.subflows as S).sf;
        chart.stageMap.delete('sf:fn');
      },
      'start',
    )
      .addSubFlowChartNext('sf', oneStage('sub', log), 'Sub')
      .addFunction('Ask', asks('sf'), 'ask')
      .build() as FlowChart;
    chart.stageMap.set('sf:fn', () => {
      log.push('function');
    });
    await new FlowChartExecutor(chart).run();
    expect(log).toEqual(['sub', 'sub', 'function']);
  });
});

describe('an id that is also a name every object has', () => {
  // Failed before the tables answered for their own entries only: a definition returned under such an id was taken for
  // one already there, so it was neither registered nor announced, and a later reference to it ran nothing.
  it.each(['constructor', 'toString', '__proto__'])('`%s` is an id like any other', async (id) => {
    const log: Log = [];
    const chart = flowChart<S>('Ask', asks(id), 'ask-first')
      .addFunction(
        'Asked',
        () => {
          log.push('asked, found nothing');
        },
        'asked',
      )
      .addFunction('Add', adds(id, 'found', log), 'add')
      .addSubFlowChartNext('sf-child', flowChart<S>('Ask', asks(id), 'ask').build(), 'Child')
      .build();
    const announced: string[] = [];
    const executor = new FlowChartExecutor(chart);
    executor.attachFlowRecorder({
      id: 'announced',
      onSubflowRegistered: (e) => {
        announced.push(e.subflowId);
      },
    });
    await executor.run();
    expect(log).toEqual(['asked, found nothing', 'found', 'found', 'found, function']);
    expect(announced).toEqual([id]);
    expect(({} as S).root).toBeUndefined();
  });
});
