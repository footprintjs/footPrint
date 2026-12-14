import { memorySink } from 'foottrace/write';
import { expect, it, vi } from 'vitest';

import { flowChart, FlowChartExecutor } from '../../../../src/index.js';
import { liveSkippedChartOf } from '../../../../src/skipped-writer-state.js';
import {
  declareSkippedWriterPaths,
  readSkippedWriters,
  skippedWriterCaptureOptions,
} from '../../../../src/skipped-writers.js';

vi.mock('foottrace/cause', async (importOriginal) => ({
  ...(await importOriginal<typeof import('foottrace/cause')>()),
  evaluateSkippedPaths: 42,
}));

it('uses the same gap when the installed skipped-writer capability is not callable', async () => {
  const options = {};
  expect(await skippedWriterCaptureOptions(options)).toBe(options);
  expect(await readSkippedWriters({}, 'target', 0)).toEqual({
    candidates: [],
    gaps: ['not-collected'],
  });
});

it('returns a gap when the skipped evaluator is unavailable', async () => {
  const chart = flowChart('Start', () => {}, 'start')
    .addFunction('Finish', () => {}, 'finish')
    .build();
  const sink = memorySink();
  const executor = new FlowChartExecutor(chart, await skippedWriterCaptureOptions({ sink }));
  await executor.run();
  const snapshot = executor.getSnapshot();
  expect(liveSkippedChartOf(snapshot)).toBeUndefined();
  expect(await readSkippedWriters(snapshot, 'target', snapshot.commitLog.length)).toEqual({
    candidates: [],
    gaps: ['not-collected'],
  });
  expect(sink.entries.find((entry) => entry.kind === 'closed')?.meta).not.toHaveProperty('skippedChart');
});

it('keeps declared skipped paths uncollected without a callable evaluator', async () => {
  const chart = flowChart('Start', () => {}, 'start')
    .addDeciderFunction('Choose', () => 'send', 'choose')
    .addFunctionBranch('send', 'Send', (scope) => scope.$setValue('sent', true), 'send-stage')
    .addFunctionBranch('skip', 'Skip', (scope) => scope.$setValue('target', 1), 'skip-stage')
    .end()
    .build();
  const skipped = chart.root.next?.children?.[1];
  if (!skipped) throw new Error('Expected skipped placement');
  declareSkippedWriterPaths(skipped, ['target']);
  const sink = memorySink();
  const executor = new FlowChartExecutor(chart, await skippedWriterCaptureOptions({ sink }));
  await executor.run();
  const snapshot = executor.getSnapshot();
  expect(snapshot.sharedState.sent).toBe(true);
  expect(snapshot.sharedState).not.toHaveProperty('target');
  expect(liveSkippedChartOf(snapshot)).toBeUndefined();
  expect(await readSkippedWriters(snapshot, 'target', snapshot.commitLog.length)).toEqual({
    candidates: [],
    gaps: ['not-collected'],
  });
  expect(sink.entries.find((entry) => entry.kind === 'closed')?.meta).not.toHaveProperty('skippedChart');
});
