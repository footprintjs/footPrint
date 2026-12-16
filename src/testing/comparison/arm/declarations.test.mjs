import { expect, it } from 'vitest';
import { flowChart, FlowChartExecutor } from '../../../index.js';
import { comparePauseResume } from '../../compare.ts';
import { runScenario } from '../../scenario.ts';

const plain = () =>
  new FlowChartExecutor(
    flowChart(
      'Value',
      (s) => {
        s.value = 3;
      },
      'value',
    ).build(),
  );
const pausing = () =>
  new FlowChartExecutor(
    flowChart(
      'Start',
      (s) => {
        s.value = 3;
      },
      'start',
    )
      .addPausableFunction(
        'Ask',
        {
          execute: () => ({ prompt: 'approve test' }),
          resume(s, answer) {
            expect(answer).toBe(true);
            s.value = 3;
          },
        },
        'ask',
      )
      .build(),
  );
const spec = (mode) => ({
  mode,
  maxPauses: 1,
  fresh: (arm) => ({ executor: arm === 'direct' ? plain() : pausing() }),
  acceptPause: () => true,
  answer: () => true,
  observe: (s) => s.sharedState.value,
  assertEqual: (a, b) => expect(a).toBe(b),
});

it.each(['same', 'cross'])('refuses equal completed charts without resuming in %s mode', async (mode) => {
  let observed = 0,
    answers = 0,
    predicates = 0;
  await expect(
    comparePauseResume({
      ...spec(mode),
      fresh: () => ({ executor: plain() }),
      acceptPause: () => {
        predicates++;
        return true;
      },
      answer: () => {
        answers++;
        return true;
      },
      observe: (s) => {
        observed++;
        return s.sharedState.value;
      },
    }),
  ).rejects.toMatchObject({
    code: 'scenario-unavailable',
    reason: 'pause-resume-not-witnessed',
  });
  expect([observed, answers, predicates]).toEqual([0, 0, 0]);
});
it.each(['same', 'cross'])('keeps a witnessed successful resume as the positive twin in %s mode', async (mode) => {
  const result = await comparePauseResume(spec(mode));
  expect(result.run.pauses).toBe(1);
  expect(result.run.state.value).toBe(3);
});
it('captures the zero pause limit before an async factory mutates its declaration', async () => {
  let answers = 0;
  const options = {
    mode: 'same',
    maxPauses: 0,
    acceptPause: () => true,
    answer: () => {
      answers++;
      return true;
    },
    async fresh() {
      await Promise.resolve();
      options.maxPauses = 1;
      return { executor: pausing() };
    },
  };
  await expect(runScenario(options)).rejects.toMatchObject({ reason: 'declared-pause-limit-reached' });
  expect(answers).toBe(0);
});
it('captures the comparison bound before the controller callback', async () => {
  let answers = 0;
  const options = {
    ...spec('same'),
    maxPauses: 0,
    async onController() {
      await Promise.resolve();
      options.maxPauses = 1;
    },
    answer: () => {
      answers++;
      return true;
    },
  };
  await expect(comparePauseResume(options)).rejects.toMatchObject({ reason: 'declared-pause-limit-reached' });
  expect(answers).toBe(0);
});
it('captures direct mode before an async factory mutates it into resume permission', async () => {
  let answers = 0;
  const options = {
    mode: 'direct',
    maxPauses: 1,
    acceptPause: () => true,
    answer: () => {
      answers++;
      return true;
    },
    async fresh() {
      await Promise.resolve();
      options.mode = 'same';
      return { executor: pausing() };
    },
  };
  await expect(runScenario(options)).rejects.toMatchObject({ reason: 'direct-arm-paused' });
  expect(answers).toBe(0);
});
