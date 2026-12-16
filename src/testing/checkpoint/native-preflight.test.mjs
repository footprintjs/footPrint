import { commitValueAtWithBasis, readStoredRecord } from 'foottrace';
import { memorySink } from 'foottrace/write';
import { expect, it } from 'vitest';
import { FlowChartExecutor, flowChart } from '../../index.js';
import { resumeDetachedCheckpoint } from './resume.ts';

const chart = () =>
  flowChart(
    'Seed',
    (s) => {
      s.present = 1;
      s.deleted = 'before';
    },
    'seed',
  )
    .addPausableFunction(
      'Ask',
      {
        execute: () => ({ question: 'approve' }),
        resume: (s, answer) => {
          s.present = 2;
          s.answer = answer;
          delete s.deleted;
        },
      },
      'ask',
    )
    .build();

it.each(['full', 'delta'])('real native fresh resume and saved named queries (%s)', async (commitValues) => {
  const first = new FlowChartExecutor(chart());
  await first.run();
  const detached = JSON.parse(JSON.stringify(first.getCheckpoint()));
  const before = JSON.stringify(detached);
  const sink = memorySink();
  const fresh = new FlowChartExecutor(chart(), { sink, commitValues });
  expect((await resumeDetachedCheckpoint(fresh, detached, 'accepted')).status).toBe('resumed');
  const live = fresh.getSnapshot();
  expect(live.sharedState.present).toBe(2);
  expect(live.sharedState.answer).toBe('accepted');
  expect(JSON.stringify(detached)).toBe(before);
  const saved = readStoredRecord(JSON.parse(JSON.stringify(sink.entries))).root(live.runId);
  expect(saved).toBeDefined();
  expect(saved.complete).toBe(true);
  for (const key of ['present', 'deleted', 'never-written']) {
    const actual = commitValueAtWithBasis(saved.commitLog, saved.commitLog.length - 1, key, {
      initialState: saved.initialState,
    });
    const expected = commitValueAtWithBasis(live.commitLog, live.commitLog.length - 1, key, {
      initialState: live.initialState,
    });
    expect(actual).toEqual(expected);
  }
  expect(readStoredRecord([]).root(live.runId)).toBeUndefined();
  expect(readStoredRecord(sink.entries.filter((e) => e.kind !== 'closed')).root(live.runId).complete).toBe(false);
});

it('plain data with an invalid native format keeps the native refusal', async () => {
  const fresh = new FlowChartExecutor(chart());
  await expect(resumeDetachedCheckpoint(fresh, { sharedState: {} }, true)).rejects.toThrow();
});
