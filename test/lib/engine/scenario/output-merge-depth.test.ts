/**
 * How deep an `outputMapper` result is merged into the parent, by depth and by
 * `arrayMerge`: the table in docs/guides/patterns.md, on a real run. The engine
 * and the guide agreed. The comment on `arrayMerge` did not, and a reader of it
 * lost the older entries of a deep list.
 */
import { describe, expect, it } from 'vitest';

import { ArrayMergeMode } from '../../../../src/advanced.js';
import { flowChart, FlowChartExecutor } from '../../../../src/index.js';

type S = Record<string, any>;

async function merged(arrayMerge?: ArrayMergeMode, commitValues?: 'full' | 'delta') {
  const child = flowChart<S>(
    'Work',
    (s) => {
      s.ok = true;
    },
    'work',
  ).build();
  const chart = flowChart<S>(
    'Seed',
    (s) => {
      s.top = [1];
      s.box = { list: [1], kept: 'box', inner: { list: [1], kept: 'inner', deep: { list: [1], lost: 'deep' } } };
    },
    'seed',
  )
    .addSubFlowChartNext('child', child, 'Child', {
      outputMapper: () => ({ top: [2], box: { list: [2], inner: { list: [2], deep: { list: [2] } } } }),
      ...(arrayMerge && { arrayMerge }),
    })
    .build();
  const executor = new FlowChartExecutor(chart, { commitValues });
  await executor.run();
  return executor.getSnapshot().sharedState as S;
}

describe.each(['full', 'delta'] as const)('outputMapper merge depth, %s log', (commitValues) => {
  it.each([
    ['default', undefined, [1, 2]],
    ['concat', ArrayMergeMode.Concat, [1, 2]],
    ['replace', ArrayMergeMode.Replace, [2]],
  ])('%s: only a top-level list follows arrayMerge', async (_name, mode, top) => {
    expect(await merged(mode, commitValues)).toEqual({
      top,
      box: {
        list: [1, 2], // a direct field: appended in every mode
        kept: 'box',
        inner: {
          list: [2], // one level deeper: replaced in every mode
          kept: 'inner',
          deep: { list: [2] }, // replaced whole
        },
      },
    });
  });
});
