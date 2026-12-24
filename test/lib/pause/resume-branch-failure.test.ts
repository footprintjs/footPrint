/**
 * A BRANCH THAT FAILS AFTER THE ANSWER fails as a branch does on a run.
 *
 * A fork or selector keeps a failed branch as that branch's result and goes on; with `failFast` it fails as well.
 * Through 16.0.0 a resumed branch was outside its fan-out, so its failure always failed the run: the step after the
 * fan-out never ran, and a sibling that still waited was never asked.
 *
 * Random charts of the same rule: resume-in-branch.property.test.ts.
 *
 * Test type: functional and boundary, both resume modes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FlowChart } from '../../../src/index.js';
import { flowChart, FlowChartExecutor, interrupt } from '../../../src/index.js';
import type { ResumeMode } from './resume-real-chart-fixture.js';

type S = any;
type Ask = (s: S, reason?: string) => string;

const asks: Ask = (s, reason = 'q') => interrupt<string>(s, { reason });
const answersAtOnce: Ask = () => 'yes';
const stage = (id: string, fn: (s: S) => unknown) => ({ id, name: id, fn });
const log: string[] = [];
const silent = () => undefined;
const logger = { debug: silent, log: silent, warn: silent, error: silent, info: (line: string) => log.push(line) };
const seed = () => flowChart('Seed', () => undefined, 'seed').setLogger(logger as never) as any;
const withJoin = (b: any): FlowChart =>
  b
    .addFunction(
      'Join',
      (s: S) => {
        s.joined = true;
      },
      'join',
    )
    .build();
const beside = stage('beside', () => 'fine');

/** Writes the answer, then fails. */
const breaksAfter = (ask: Ask, error: Error) =>
  stage('left', (s) => {
    s.k = ask(s);
    throw error;
  });

async function finish(chart: FlowChart, mode: ResumeMode, edit = (checkpoint: any) => checkpoint) {
  const throttled: unknown[] = [];
  const open = () => {
    const executor = new FlowChartExecutor(chart, {
      throttlingErrorChecker: (error: unknown) => (error as { code?: string }).code === 'SLOW_DOWN',
    } as never);
    executor.attachFlowRecorder({
      id: 'throttled',
      onThrottled: (event: any) => {
        throttled.push([event.stageName, event.message]);
      },
    } as never);
    return executor;
  };
  let executor = open();
  const questions: string[] = [];
  let result: any = await executor.run().catch((error: unknown) => ({ rejectedWith: error }));
  while (executor.isPaused()) {
    const checkpoint = edit(executor.getCheckpoint()!);
    questions.push((checkpoint.pauseData as { reason: string }).reason);
    if (mode === 'cross') executor = open();
    result = await executor
      .resume(mode === 'cross' ? JSON.parse(JSON.stringify(checkpoint)) : checkpoint, 'yes')
      .catch((error: unknown) => ({ rejectedWith: error }));
  }
  return { result, questions, throttled, state: executor.getSnapshot().sharedState as S, executor };
}

const failedStage = (executor: FlowChartExecutor) => executor.getFailureContext()?.stage?.runtimeStageId.split('#')[0];

beforeEach(() => {
  for (const level of ['info', 'log', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe.each<ResumeMode>(['same', 'cross'])('a branch that fails after the answer — %s-executor', (mode) => {
  const broke = Object.assign(new RangeError('broke'), { code: 'SLOW_DOWN' });

  it.each<[string, (ask: Ask) => any]>([
    ['a fork', (ask) => seed().addListOfFunction([breaksAfter(ask, broke), beside])],
    [
      'a selector',
      (ask) =>
        seed()
          .addSelectorFunction('Pick', () => ['left', 'beside'], 'pick')
          .addFunctionBranch('left', 'left', breaksAfter(ask, broke).fn)
          .addFunctionBranch('beside', 'beside', beside.fn)
          .end(),
    ],
  ])('%s goes on: the step after it runs, and what the branch wrote stays', async (_name, build) => {
    for (const ask of [answersAtOnce, asks]) {
      log.length = 0;
      const run = await finish(withJoin(build(ask)), mode);

      expect(run.result).toBeUndefined();
      expect(run.state).toMatchObject({ joined: true, runs: { left: { k: 'yes' } } });
      expect(run.executor.getFailureContext()).toBeUndefined();
      // Whoever a fan-out tells is told once.
      expect(run.throttled).toEqual([['left', 'broke']]);
      expect(log.filter((line) => line.includes('Error for id'))).toEqual([expect.stringContaining('left')]);
    }
  });

  it('with nothing after the fan-out, the table holds the failure', async () => {
    const { result } = await finish(
      seed()
        .addListOfFunction([breaksAfter(asks, broke), beside])
        .build(),
      mode,
    );

    expect(result.left).toEqual({ id: 'left', result: broke, isError: true });
    expect(result.beside).toEqual({ id: 'beside', result: 'fine', isError: false });
  });

  it('`failFast` fails the run with that error, and names the step', async () => {
    for (const ask of [answersAtOnce, asks]) {
      const chart = withJoin(seed().addListOfFunction([breaksAfter(ask, broke), beside], { failFast: true }));
      const run = await finish(chart, mode);

      expect(run.result.rejectedWith).toBe(broke);
      expect(run.state).not.toHaveProperty('joined');
      expect(failedStage(run.executor)).toBe('left');
    }
  });

  it('a mounted sub-flowchart that fails inside is a branch that failed', async () => {
    for (const ask of [answersAtOnce, asks]) {
      const inner = flowChart(
        'In',
        (s: S) => {
          s.k = ask(s);
          throw broke;
        },
        'in',
      ).build();
      const run = await finish(withJoin(seed().addSubFlowChart('sf', inner, 'SF').addListOfFunction([beside])), mode);

      expect(run.result).toBeUndefined();
      expect(run.state.joined).toBe(true);
      expect(run.executor.getFailureContext()).toBeUndefined();
    }
  });

  it('a fan-out inside a sub-flowchart keeps its branch’s failure there', async () => {
    const inner = withJoin(seed().addListOfFunction([breaksAfter(asks, broke), beside]));
    const chart = seed()
      .addSubFlowChartNext('sf', inner, 'SF', { outputMapper: (out: S) => ({ innerJoined: out.joined }) })
      .build();

    expect((await finish(chart, mode)).state).toMatchObject({ innerJoined: true });
  });

  it('a sibling that still waits is asked next, and the table holds both', async () => {
    const right = stage('right', (s) => `right ${asks(s, 'r')}`);
    const chart = seed()
      .addListOfFunction([breaksAfter(asks, broke), right])
      .build();
    const { result, questions } = await finish(chart, mode);

    expect(questions).toEqual(['q', 'r']);
    expect(result.left.isError).toBe(true);
    expect(result.left.result).toMatchObject({ name: 'RangeError', message: 'broke', code: 'SLOW_DOWN' });
    expect(result.right).toEqual({ id: 'right', result: 'right yes', isError: false });
  });

  it('with `failFast` a sibling that still waits is not asked', async () => {
    const right = stage('right', (s) => asks(s, 'r'));
    const chart = seed()
      .addListOfFunction([breaksAfter(asks, broke), right], { failFast: true })
      .build();
    const { result, questions } = await finish(chart, mode);

    expect(questions).toEqual(['q']);
    expect(result.rejectedWith).toBe(broke);
  });

  describe('a write that cannot be stored', () => {
    const spoils = (ask: Ask, value: () => unknown) =>
      stage('left', (s) => {
        ask(s);
        s.k = value();
      });
    const VALUES: [string, () => unknown][] = [
      ['a function', () => () => 'left'],
      ['a response', () => new Response('left')],
    ];

    it.each(VALUES)('%s, in the step that is the branch: the fan-out fails with it', async (_name, value) => {
      for (const ask of [answersAtOnce, asks]) {
        const run = await finish(withJoin(seed().addListOfFunction([spoils(ask, value), beside])), mode);

        expect(String(run.result?.rejectedWith)).toMatch(/DataCloneError/);
        expect(run.state).not.toHaveProperty('joined');
        expect(failedStage(run.executor)).toBe('left');
      }
    });

    it('in a branch with a `resume` handler, and a sibling that waits is not asked', async () => {
      const chart = withJoin(
        seed()
          .addSelectorFunction('Pick', () => ['left', 'right'], 'pick')
          .addPausableFunctionBranch('left', 'left', {
            execute: () => ({ reason: 'q' }),
            resume: (s: S) => {
              s.k = () => 'left';
            },
          })
          .addFunctionBranch('right', 'right', (s: S) => asks(s, 'r'))
          .end(),
      );
      const run = await finish(chart, mode);

      expect(run.questions).toEqual(['q']);
      expect(String(run.result?.rejectedWith)).toMatch(/DataCloneError/);
      expect(run.state).not.toHaveProperty('joined');
    });

    it('in a later step of the branch: that branch failed, and the run goes on', async () => {
      for (const ask of [answersAtOnce, asks]) {
        const inner = flowChart('In', () => undefined, 'in')
          .addFunction('Left', spoils(ask, () => () => 'left').fn, 'left')
          .build();
        const run = await finish(withJoin(seed().addSubFlowChart('sf', inner, 'SF').addListOfFunction([beside])), mode);

        expect(run.result).toBeUndefined();
        expect(run.state.joined).toBe(true);
      }
    });
  });

  it('`failFast` on the inner fan-out only: that one fails, and the outer one keeps it', async () => {
    for (const ask of [answersAtOnce, asks]) {
      const inner = seed()
        .addListOfFunction([breaksAfter(ask, broke), beside], { failFast: true })
        .build();
      const run = await finish(withJoin(seed().addSubFlowChart('sf', inner, 'SF').addListOfFunction([beside])), mode);

      expect(run.result).toBeUndefined();
      expect(run.state.joined).toBe(true);
    }
  });

  // The two ways to refuse an answer that the change log names.
  describe('an answer that is not accepted keeps its question open', () => {
    const answerInTurn = async (chart: FlowChart, answers: string[]) => {
      let executor = new FlowChartExecutor(chart);
      await executor.run();
      const asked: unknown[] = [];
      const refused: string[] = [];
      let checkpoint = JSON.parse(JSON.stringify(executor.getCheckpoint()));
      for (const answer of answers) {
        asked.push(checkpoint.pauseData);
        if (mode === 'cross') executor = new FlowChartExecutor(chart);
        await executor.resume(checkpoint, answer).catch((error: Error) => refused.push(error.message));
        // A rejected resume leaves the caller with the checkpoint it had.
        if (executor.isPaused()) checkpoint = JSON.parse(JSON.stringify(executor.getCheckpoint()));
      }
      return { asked, refused, state: executor.getSnapshot().sharedState as S };
    };

    it('a `resume` handler throws, and every fan-out around it has `failFast`', async () => {
      const gate = (who: string) =>
        flowChart(who, () => undefined, who)
          .addPausableFunction(
            'Ask',
            {
              execute: () => ({ who }),
              resume: (s: S, answer: string) => {
                if (answer !== who) throw new Error(`${answer} may not answer for ${who}`);
                s.by = answer;
              },
            },
            'ask',
          )
          .build();
      const chart = withJoin(
        seed()
          .addSubFlowChart('ann', gate('ann'), 'Ann', { outputMapper: (out: S) => ({ ann: out.by }) })
          .addSubFlowChart('bob', gate('bob'), 'Bob', { outputMapper: (out: S) => ({ bob: out.by }) })
          .addListOfFunction([beside], { failFast: true }),
      );
      const run = await answerInTurn(chart, ['eve', 'ann', 'eve', 'bob']);

      expect(run.asked).toEqual([{ who: 'ann' }, { who: 'ann' }, { who: 'bob' }, { who: 'bob' }]);
      expect(run.refused).toEqual(['eve may not answer for ann', 'eve may not answer for bob']);
      expect(run.state).toMatchObject({ ann: 'ann', bob: 'bob', joined: true });
    });

    it('an ordinary step asks again with `interrupt()`', async () => {
      const gate = (who: string) =>
        stage(who, (s) => {
          let answer = interrupt<string>(s, { reason: who });
          while (answer !== who) answer = interrupt<string>(s, { reason: `${who}, not ${answer}` });
          s.by = answer;
        });
      const chart = withJoin(seed().addListOfFunction([gate('ann'), gate('bob')]));
      const run = await answerInTurn(chart, ['eve', 'ann', 'eve', 'bob']);

      expect(run.asked).toEqual(['ann', 'ann, not eve', 'bob', 'bob, not eve'].map((reason) => ({ reason })));
      expect(run.refused).toEqual([]);
      expect(run.state).toMatchObject({ joined: true, runs: { ann: { by: 'ann' }, bob: { by: 'bob' } } });
    });
  });

  it('a later step that fails is what the run fails with, even with the very same error', async () => {
    const chart = seed()
      .addListOfFunction([breaksAfter(asks, broke), beside])
      .addFunction(
        'Join',
        () => {
          throw broke;
        },
        'join',
      )
      .build();
    const run = await finish(chart, mode);

    expect(run.result.rejectedWith).toBe(broke);
    expect(failedStage(run.executor)).toBe('join');
  });

  it('a question asked where nobody can answer still ends the run', async () => {
    const inner = flowChart('In', () => undefined, 'in').build();
    const left = stage('left', (s) => {
      asks(s);
      return {
        id: 'left',
        name: 'left',
        isSubflowRoot: true,
        subflowId: 'made',
        subflowDef: inner,
        subflowMountOptions: { inputMapper: () => asks(s, 'in a mapper') },
      };
    });
    const run = await finish(withJoin(seed().addListOfFunction([left, beside])), mode);

    expect(run.result.rejectedWith).toBeInstanceOf(Error);
    expect(run.state).not.toHaveProperty('joined');
  });

  describe('a checkpoint of 15.4.0 or older does not say what the other branches gave', () => {
    const older = ({ settledFanOuts: _dropped, ...checkpoint }: any) => checkpoint;

    it('where the table is the value, the run fails, as it did: the failure is not lost', async () => {
      const chart = seed()
        .addListOfFunction([breaksAfter(asks, broke), beside])
        .build();

      expect((await finish(chart, mode, older)).result.rejectedWith).toBe(broke);
    });

    it('where a step follows, no table is needed and the run goes on', async () => {
      const chart = withJoin(seed().addListOfFunction([breaksAfter(asks, broke), beside]));

      expect((await finish(chart, mode, older)).state.joined).toBe(true);
    });
  });
});
