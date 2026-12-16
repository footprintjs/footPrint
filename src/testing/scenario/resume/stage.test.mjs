import { expect, it } from 'vitest';
import { comparePauseResume, runScenario } from '../../../testing.ts';
import { scenario, chart } from '../fixture.mjs';
import { flowChart, FlowChartExecutor } from '../../../index.js';

it.each(['same', 'cross'])('answers each actual pause on the %s path', async (mode) => {
  const { run } = await comparePauseResume(scenario({ mode }));
  expect(run.state.answers).toEqual([1, 2]);
  expect(run.checkpoints).toHaveLength(2);
  expect(run.legs).toHaveLength(3);
});
it('keeps an answer-source failure original and supplies it only once', async () => {
  const original = new Error('answer unavailable');
  let calls = 0;
  await expect(
    comparePauseResume(
      scenario({
        answer() {
          calls++;
          throw original;
        },
      }),
    ),
  ).rejects.toBe(original);
  expect(calls).toBe(1);
});

it.each([2, 20])('records exactly the declared N=%s pause answers, with no hidden attempts', async (rounds) => {
  let answers = 0;
  let factories = 0;
  const { run } = await comparePauseResume(
    scenario({
      fresh(mode) {
        factories++;
        return { executor: new FlowChartExecutor(chart(mode, rounds)) };
      },
      maxPauses: rounds,
      answer(n) {
        answers++;
        return n;
      },
      collectLegs: false,
    }),
  );
  expect({ answers, pauses: run.pauses, factories }).toEqual({
    answers: rounds,
    pauses: rounds,
    factories: rounds + 2,
  });
});

it('isolates retained cross checkpoint evidence from native annotations after ordinary callbacks', async () => {
  let answered;
  let received;
  let factories = 0;
  let calls = 0;
  const options = { env: { suite: 'checkpoint-isolation' } };
  const result = await runScenario({
    mode: 'cross',
    maxPauses: 1,
    collectLegs: false,
    acceptPause: (checkpoint) => checkpoint.pausedStageId === 'ask',
    fresh() {
      factories++;
      const executor = new FlowChartExecutor(chart('pause', 1));
      const nativeResume = executor.resume.bind(executor);
      executor.resume = (checkpoint, answer, actualOptions) => {
        calls++;
        received = checkpoint;
        expect(actualOptions).toBe(options);
        checkpoint.pauseData.label = 'resume annotation';
        checkpoint.pauseData.fromOptions.visible = false;
        return nativeResume(checkpoint, answer, actualOptions);
      };
      return { executor };
    },
    answer(_n, checkpoint) {
      answered = checkpoint;
      checkpoint.pauseData.label = 'before-resume';
      return 1;
    },
    resumeOptions(_n, checkpoint) {
      expect(checkpoint).toBe(answered);
      checkpoint.pauseData.fromOptions = { visible: true };
      return options;
    },
  });
  expect(result.checkpoints[0]).toBe(answered);
  expect(result.checkpoints[0].pauseData).toMatchObject({
    label: 'before-resume',
    fromOptions: { visible: true },
  });
  expect(received).not.toBe(answered);
  expect(received.pauseData.fromOptions).not.toBe(answered.pauseData.fromOptions);
  expect(result.state.answers).toEqual([1]);
  expect({ factories, calls, pauses: result.pauses }).toEqual({ factories: 2, calls: 1, pauses: 1 });
});

it.each(['answer', 'resumeOptions'])('refuses non-plain data added by %s before native cross resume', async (port) => {
  let reads = 0;
  let calls = 0;
  let answers = 0;
  let optionCalls = 0;
  const poison = (checkpoint) =>
    Object.defineProperty(checkpoint.pauseData, 'foreign', {
      enumerable: true,
      get() {
        reads++;
        return 'not plain data';
      },
    });
  let failure;
  try {
    await runScenario({
      mode: 'cross',
      maxPauses: 1,
      collectLegs: false,
      acceptPause: () => true,
      fresh() {
        const executor = new FlowChartExecutor(chart('pause', 1));
        const nativeResume = executor.resume.bind(executor);
        executor.resume = (...args) => {
          calls++;
          return nativeResume(...args);
        };
        return { executor };
      },
      answer(_n, checkpoint) {
        answers++;
        if (port === 'answer') poison(checkpoint);
        return 1;
      },
      resumeOptions(_n, checkpoint) {
        optionCalls++;
        if (port === 'resumeOptions') poison(checkpoint);
      },
    });
  } catch (error) {
    failure = error;
  }
  expect({ reads, calls, answers, optionCalls }).toEqual({ reads: 0, calls: 0, answers: 1, optionCalls: 1 });
  expect(failure).toMatchObject({ reason: 'checkpoint-not-plain-data' });
});

it('preserves an original native cross-resume error without another answer or attempt', async () => {
  const original = new Error('native resumed stage failed');
  let factories = 0;
  let answers = 0;
  let resumes = 0;
  await expect(
    runScenario({
      mode: 'cross',
      maxPauses: 1,
      collectLegs: false,
      acceptPause: () => true,
      fresh() {
        factories++;
        return {
          executor: new FlowChartExecutor(
            flowChart(
              'Ask',
              {
                execute: () => ({ question: 'continue' }),
                resume() {
                  resumes++;
                  throw original;
                },
              },
              'ask',
            ).build(),
          ),
        };
      },
      answer() {
        answers++;
        return true;
      },
    }),
  ).rejects.toBe(original);
  expect({ factories, answers, resumes }).toEqual({ factories: 2, answers: 1, resumes: 1 });
});
