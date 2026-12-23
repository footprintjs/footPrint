/**
 * KNOWN LIMITATIONS of resume — pinned, not hidden (9.28.0).
 *
 * What a resume still does NOT rebuild. None is silent: each either refuses
 * loudly or is a difference in WHERE a resumed stage runs, stated here.
 *
 *   1. A pause inside a LAZY subflow (`addLazySubFlowChart*`) is not
 *      resumable: the lazy graph is resolved at run time and is not in the
 *      chart a resume walks, so `resume()` refuses the checkpoint ("not
 *      found") instead of guessing. (The same holds for a pause inside an
 *      `addParallelForEach` branch — its branch charts are generated at run
 *      time too.)
 *   2. The resumed child of a fan-out runs outside the fan-out's
 *      `Promise.allSettled`: if it FAILS after the resume, the run fails —
 *      on the run, a failing fork child was contained and the join ran.
 *      (As in 9.27.0.)
 *   3. A branch that loops back ABOVE its own fork or selector, with nothing
 *      after that fan-out: each pass is then a table inside the table of the
 *      pass before. A resume gives the table of the last pass only. (Before
 *      15.4.1 it gave the resumed branch's own value.) The tables of the
 *      passes before are not in the checkpoint, so that its size does not
 *      follow the number of passes.
 *   4. A branch that loops back ABOVE its own fork or selector, and a step that
 *      then asks. That step ran inside the branch, but the chart shows it in
 *      a place of its own, and the resume reads its place from the chart. It
 *      goes on under the wrong `runs.<branch>`, its answer can be lost, and
 *      the step after the inner pass of the fan-out does not run. (16.0.0
 *      was wrong here in another way: the answer went to the parent's keys.)
 *
 * What USED to be here and is fixed in 9.28.0: a paused subflow mounted as a
 * decider branch (its decider's `next` ran inside the subflow) or as a fork
 * child (the join never ran) — see resume-dispatchers.test.ts. And fixed after
 * 16.0.0: a paused STAGE in a branch of a fork or selector wrote over its
 * dispatcher's keys instead of its own `runs.<branch>` — see
 * resume-in-branch.test.ts.
 *
 * WHEN A TEST HERE FAILS, the limitation is fixed: move the chart into the
 * suite with its healthy expectation, delete it here, and update the engine
 * README ("Resume re-entry") and .claude/rules/backtracking.md.
 */

import { describe, expect, it } from 'vitest';

import type { FlowChart } from '../../../src/index.js';
import { flowChart, FlowChartExecutor, interrupt } from '../../../src/index.js';
import type { ResumeMode, S } from './resume-real-chart-fixture.js';

function asks(): FlowChart {
  return flowChart('Start', () => undefined, 'sf-start')
    .addPausableFunction(
      'Ask',
      {
        execute: () => ({ question: 'q' }),
        resume: (s: S, input: unknown) => {
          s.answer = input;
        },
      },
      'sf-ask',
    )
    .build();
}

describe.each<ResumeMode>(['same', 'cross'])('KNOWN LIMITATION — %s-executor', (mode) => {
  it('1: a pause inside a LAZY subflow is refused, loudly, at resume()', async () => {
    const chart = flowChart('Init', () => undefined, 'init')
      .addLazySubFlowChartNext('lz', asks, 'Lazy', {
        outputMapper: (sf: Record<string, unknown>) => ({ answer: sf.answer }),
      })
      .build();
    const first = new FlowChartExecutor(chart);
    await first.run();
    const checkpoint = mode === 'cross' ? JSON.parse(JSON.stringify(first.getCheckpoint())) : first.getCheckpoint()!;
    expect(checkpoint.subflowPath).toEqual(['lz']);
    const executor = mode === 'cross' ? new FlowChartExecutor(chart) : first;

    // Healthy: the answer lands. Today: refused — the lazy graph is not in the chart.
    await expect(executor.resume(checkpoint, { n: 1 })).rejects.toThrow(/Cannot resume: stage 'lz\/sf-ask' not found/);
  });

  it('2: a resumed fork child that FAILS fails the run (on the run, the fork contained it)', async () => {
    const failing = flowChart('Start', () => undefined, 'sf-start')
      .addPausableFunction(
        'Ask',
        {
          execute: () => ({ question: 'q' }),
          resume: () => {
            throw new Error('the resumed child failed');
          },
        },
        'sf-ask',
      )
      .build();
    const chart = flowChart('Seed', () => undefined, 'seed')
      .addSubFlowChart('fa', failing, 'FA')
      .addFunction(
        'Join',
        (s: S) => {
          s.joined = true;
        },
        'join',
      )
      .build();
    const first = new FlowChartExecutor(chart);
    await first.run();
    const checkpoint = mode === 'cross' ? JSON.parse(JSON.stringify(first.getCheckpoint())) : first.getCheckpoint()!;
    const executor = mode === 'cross' ? new FlowChartExecutor(chart) : first;

    // Healthy: contained, the join runs. Today: the failure reaches the caller.
    await expect(executor.resume(checkpoint, {})).rejects.toThrow('the resumed child failed');
  });

  it('3: a branch that loops back above its own selector keeps the table of the last pass only', async () => {
    const run = async (ask: boolean) => {
      let pass = 0;
      const build = () =>
        flowChart(
          'Seed',
          () => {
            pass++;
          },
          'seed',
        )
          .addSelectorFunction('Pick', () => (pass < 3 ? ['work', 'note'] : ['stop']), 'pick')
          .addFunctionBranch('work', 'Work', (s: S) => {
            if (ask && pass === 2) interrupt(s, 'q');
            return { id: 'again', name: 'Again', next: { id: 'seed', name: 'Seed' } } as never;
          })
          .addFunctionBranch('note', 'Note', () => `note ${pass}`)
          .addFunctionBranch('stop', 'Stop', () => 'stopped')
          .end()
          .build();
      const executor = new FlowChartExecutor(build());
      const result = await executor.run();
      if (!ask) return result;
      const checkpoint = executor.getCheckpoint()!;
      return mode === 'same'
        ? executor.resume(checkpoint, 'yes')
        : new FlowChartExecutor(build()).resume(JSON.parse(JSON.stringify(checkpoint)), 'yes');
    };
    const entry = (id: string, result: unknown) => ({ [id]: { id, result, isError: false } });
    const lastPass = { ...entry('work', entry('stop', 'stopped')), ...entry('note', 'note 2') };

    expect(await run(false)).toEqual({ ...entry('work', lastPass), ...entry('note', 'note 1') });
    // Healthy: the same. Today: the first pass, with its 'note 1', is gone.
    expect(await run(true)).toEqual(lastPass);
  });

  it('4: a step that asks after its branch looped back above its own selector goes on in the wrong place', async () => {
    const count = (key: string) => (s: S) => {
      s[key] = ((s[key] as number) ?? 0) + 1;
    };
    const run = async (ask: boolean) => {
      const build = () =>
        flowChart('Seed', count('pass'), 'seed')
          .addSelectorFunction('Pick', () => ['work', 'note'], 'pick')
          .addFunctionBranch('work', 'Work', (s: S) =>
            s.pass === 1 ? ({ id: 'again', name: 'Again', next: { id: 'seed', name: 'Seed' } } as never) : undefined,
          )
          .addFunctionBranch('note', 'Note', (s: S) => {
            if (s.pass === 2) s.answer = ask ? interrupt(s, 'q') : 'yes';
          })
          .end()
          .addFunction('Join', count('joins'), 'join')
          .build();
      let executor = new FlowChartExecutor(build());
      await executor.run();
      if (ask) {
        const checkpoint = executor.getCheckpoint()!;
        if (mode === 'cross') executor = new FlowChartExecutor(build());
        await executor.resume(mode === 'cross' ? JSON.parse(JSON.stringify(checkpoint)) : checkpoint, 'yes');
      }
      return executor.getSnapshot().sharedState;
    };

    // The second pass runs inside `work`, so its `note` writes there, and so does the join of that pass.
    expect(await run(false)).toEqual({ pass: 1, joins: 1, runs: { work: { pass: 2, answer: 'yes', joins: 1 } } });
    // Healthy: the same. Today: `note` goes on under `runs.note`, where `pass` is 1. The answer is lost, and that join.
    expect(await run(true)).toEqual({ pass: 1, joins: 1, runs: { work: { pass: 2 } } });
  });
});
