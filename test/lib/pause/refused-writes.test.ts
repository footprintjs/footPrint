/** A refused reply is tentative. Inspect the failed attempt before a retry can replace its snapshot. */
import { stateAt } from 'foottrace';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { flowChart, FlowChartExecutor, interrupt, refuseAnswer } from '../../../src/index.js';

type State = Record<string, any>;
const wrong = new Error('wrong reviewer');

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  return () => vi.restoreAllMocks();
});

const start = () =>
  flowChart<State>(
    'Seed',
    (s) => {
      s.keep = 'initial';
      s.count = 1;
    },
    'seed',
  );

function receive(s: State, value: unknown) {
  if (value === 'ok') {
    s.answer = value;
    return;
  }
  if (s.keep !== 'initial') throw new Error('missing seed');
  s.draft = value;
  s.count = 2;
  delete s.keep;
  if (value === 'ordinary') throw wrong;
  if (value === 'caught') {
    try {
      refuseAnswer(s, wrong);
    } catch {
      s.after = 'also tentative';
    }
    return;
  }
  refuseAnswer(s, wrong);
}

describe.each(['same', 'restore'])('%s executor', (mode) => {
  describe.each(['interrupt', 'handler'])('%s', (way) => {
    for (const commitValues of ['delta', 'full'] as const) {
      it(`rejects the reply without publishing edits, then accepts a correction (${commitValues})`, async () => {
        const chart = (
          way === 'handler'
            ? start().addPausableFunction('Ask', { execute: () => 'review', resume: receive }, 'ask')
            : start().addFunction('Ask', (s) => receive(s, interrupt(s, { reason: 'review' })), 'ask')
        ).build();
        const create = () => new FlowChartExecutor(chart, { commitValues });
        const first = create();
        await first.run({});
        const saved = first.getCheckpoint();
        if (!saved) throw new Error('expected review');
        const bytes = JSON.stringify(saved);
        for (const answer of ['ordinary', 'invalid', 'caught']) {
          const e = mode === 'same' ? first : create();
          const checkpoint = mode === 'same' ? saved : JSON.parse(bytes);
          await expect(e.resume(checkpoint, answer)).rejects.toBe(wrong);
          expect(JSON.stringify(saved)).toBe(bytes);
          const snap = e.getSnapshot();
          const expected = answer === 'ordinary' ? { count: 2, draft: answer } : { count: 1, keep: 'initial' };
          expect(snap.sharedState).toEqual(expected);
          let step = snap.executionTree;
          while (step.next) step = step.next;
          expect(step.stageReads, answer).toMatchObject({ keep: 'initial' });
          const index = snap.commitLog.length - 1;
          expect(snap.commitLog[index].runtimeStageId).toMatch(/^ask#/);
          expect(stateAt(snap, index).state).toEqual(expected);
          if (answer !== 'ordinary') {
            expect(step.stageWrites ?? {}).toEqual({});
            expect(snap.commitLog[index].trace).toEqual([]);
          }
        }
        const retry = create();
        await retry.resume(JSON.parse(bytes), 'ok');
        expect(retry.getSnapshot().sharedState).toEqual({ keep: 'initial', count: 1, answer: 'ok' });
      });
    }
  });
});

it('keeps the concurrent sibling even when it finishes after the refusal', async () => {
  let startSibling!: () => void, finishSibling!: () => void;
  const started = new Promise<void>((resolve) => {
    startSibling = resolve;
  });
  const refused = new Promise<void>((resolve) => {
    finishSibling = resolve;
  });
  const chart = start()
    .addPausableFunction(
      'Ask',
      {
        execute: () => 'review',
        resume: (s) => {
          s.earlier = true;
        },
      },
      'ask',
    )
    .addListOfFunction(
      [
        {
          id: 'a',
          name: 'A',
          fn: async (s: State) => {
            await started;
            s.draft = 1;
            try {
              refuseAnswer(s, wrong);
            } finally {
              finishSibling();
            }
          },
        },
        {
          id: 'b',
          name: 'B',
          fn: async (s: State) => {
            startSibling();
            await refused;
            s.done = true;
          },
        },
      ],
      { failFast: false },
    )
    .build();
  const e = new FlowChartExecutor(chart, { commitValues: 'delta' });
  await e.run({});
  const saved = e.getCheckpoint();
  if (!saved) throw new Error('expected review');
  await expect(e.resume(saved, 'invalid')).rejects.toBe(wrong);
  const snap = e.getSnapshot();
  expect(snap.sharedState).toMatchObject({ earlier: true, runs: { b: { done: true } } });
  expect(snap.sharedState).not.toHaveProperty('runs.a.draft');
  expect(stateAt(snap, snap.commitLog.length - 1).state).toEqual(snap.sharedState);
});

it('on a fresh run refusal is still an ordinary stage error', async () => {
  const e = new FlowChartExecutor(
    start()
      .addFunction(
        'No reply',
        (s) => {
          s.attempted = true;
          refuseAnswer(s, wrong);
        },
        'plain',
      )
      .build(),
  );
  await expect(e.run({})).rejects.toBe(wrong);
  expect(e.getSnapshot().sharedState).toMatchObject({ attempted: true });
});
