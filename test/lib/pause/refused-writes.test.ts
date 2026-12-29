/** A refused reply is tentative. Inspect the failed attempt before a retry can replace its snapshot. */
import { stateAt } from 'foottrace';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ScopeFacade } from '../../../src/advanced.js';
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
        const checkpoint = mode === 'same' ? saved : JSON.parse(bytes);
        for (const answer of ['ordinary', 'invalid', 'caught']) {
          const e = mode === 'same' ? first : create();
          await expect(e.resume(checkpoint, answer)).rejects.toBe(wrong);
          expect(JSON.stringify(checkpoint)).toBe(bytes);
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
        await retry.resume(checkpoint, 'ok');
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

describe.each(['same', 'restore'])('%s executor read window', (mode) => {
  for (const commitValues of ['delta', 'full'] as const) {
    for (const twice of [false, true]) {
      it.each([false, true])(
        `keeps ${twice ? 'both reads' : 'the first read'} on refusal (${commitValues}, draft %s)`,
        async (draft) => {
          let signal!: () => void;
          const read = new Promise<void>((resolve) => {
            signal = resolve;
          });
          const chart = start()
            .addPausableFunction('Review', { execute: () => 'review', resume: () => undefined }, 'review')
            .addListOfFunction(
              [
                {
                  name: 'A',
                  id: 'a',
                  fn: async (s: State) => {
                    await read;
                    s.kept = true;
                  },
                },
                {
                  name: 'B',
                  id: 'b',
                  fn: async (s: State) => {
                    const count = s.$getValue('count');
                    signal();
                    // Let A commit between the two reads. Check the order from the log, never the clock.
                    await new Promise<void>((resolve) => setTimeout(resolve, 0));
                    if (twice) expect(s.$getValue('absent')).toBeUndefined();
                    if (draft) s.$setValue('draft', count);
                    refuseAnswer(s, wrong);
                  },
                },
              ],
              { failFast: false },
            )
            .build();
          const create = () => new FlowChartExecutor(chart, { commitValues, writeProvenance: 'reads-prefix' });
          const first = create();
          await first.run({});
          const saved = first.getCheckpoint();
          if (!saved) throw new Error('expected review');
          const bytes = JSON.stringify(saved);
          const input = mode === 'same' ? saved : JSON.parse(bytes);
          const e = mode === 'same' ? first : create();
          await expect(e.resume(input, 'invalid')).rejects.toBe(wrong);
          expect(JSON.stringify(input)).toBe(bytes);
          const snap = e.getSnapshot();
          const a = snap.commitLog.find((c) => c.stageId === 'a');
          const b = snap.commitLog.find((c) => c.stageId === 'b');
          if (a?.idx === undefined || b?.idx === undefined) throw new Error('expected both branches in the log');
          expect(a.idx).toBeLessThan(b.idx);
          expect(snap.sharedState).toHaveProperty('runs.a.kept', true);
          expect(snap.sharedState).not.toHaveProperty('runs.b.draft');
          expect(b.trace).toEqual([]);
          expect([b.beganAt, b.sawUntil]).toEqual([a.idx, twice ? b.idx : undefined]);
        },
      );
    }
  }
});

it.each([false, true])('does not publish a rollback as a user evaluation (draft %s)', async (draft) => {
  const chart = start()
    .addPausableFunction(
      'Review',
      {
        execute: () => 'review',
        resume: (s) => {
          if (draft) s.count = 2;
          refuseAnswer(s, wrong);
        },
      },
      'review',
    )
    .build();
  const e = new FlowChartExecutor(chart, {
    writeProvenance: 'reads-prefix',
    readSources: true,
    captureEvaluations: true,
  });
  await e.run({});
  const saved = e.getCheckpoint();
  if (!saved) throw new Error('expected review');
  await expect(e.resume(saved, 'invalid')).rejects.toBe(wrong);
  const last = e.getSnapshot().commitLog.at(-1);
  expect(last?.trace).toEqual([]);
  expect(last?.redactedPaths).toEqual([]);
  expect(last?.unchangedSets).toEqual(draft ? null : []);
});

describe.each(['delta', 'full'] as const)('custom scope factory (%s)', (commitValues) => {
  for (const restore of [false, true]) {
    for (const inFactory of [false, true]) {
      it(`takes back both writes on ${restore ? 'restart' : 'live resume'} with the first in the ${
        inFactory ? 'factory' : 'handler'
      }`, async () => {
        let answering = false;
        let factoryWrites = 0;
        const chart = flowChart<unknown, ScopeFacade>(
          'Seed',
          (s) => {
            s.setValue('keep', 1);
          },
          'seed',
        )
          .addPausableFunction(
            'Ask',
            {
              execute: () => 'review',
              resume: (s, answer) => {
                if (!inFactory) s.setValue('early', 1);
                s.setValue('late', 1);
                if (answer === 'invalid') refuseAnswer(s, wrong);
              },
            },
            'ask',
          )
          .build();
        const create = () =>
          new FlowChartExecutor(chart, {
            commitValues,
            scopeFactory(ctx, name, input, env) {
              const scope = new ScopeFacade(ctx, name, input, env);
              if (answering && inFactory && name === 'Ask') {
                factoryWrites++;
                scope.setValue('early', 1);
              }
              return scope;
            },
          });
        const first = create();
        await first.run({});
        const wait = first.getCheckpoint();
        if (!wait) throw new Error('expected review');
        const bytes = JSON.stringify(wait);
        const executor = restore ? create() : first;
        answering = true;
        const checkpoint = restore ? JSON.parse(bytes) : wait;
        await expect(executor.resume(checkpoint, 'invalid')).rejects.toBe(wrong);
        expect(factoryWrites).toBe(Number(inFactory));
        expect(JSON.stringify(checkpoint)).toBe(bytes);
        const snap = executor.getSnapshot();
        expect(snap.sharedState).toEqual({ keep: 1 });
        expect(stateAt(snap, snap.commitLog.length - 1).state).toEqual({ keep: 1 });
        const corrected = create();
        await corrected.resume(JSON.parse(bytes), 'ok');
        expect(corrected.getSnapshot().sharedState).toEqual({ keep: 1, early: 1, late: 1 });
      });
    }
  }
});
