import { expect, it, vi } from 'vitest';
import { flowChart, FlowChartExecutor } from '../../../index.js';
import { runScenario } from '../../scenario.ts';
import { comparePauseResume } from '../../compare.ts';

function executor(paused) {
  return new FlowChartExecutor(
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
          execute(s) {
            if (paused) return { question: 'q' };
            s.answer = true;
          },
          resume(s, answer) {
            s.answer = answer;
          },
        },
        'ask',
      )
      .build(),
  );
}
function setup(port, limit) {
  const subject = executor(true),
    direct = executor(false),
    resumes = vi.spyOn(subject, 'resume');
  const calls = { predicates: 0, answers: 0, receivers: [] };
  const spec = {
    mode: 'same',
    maxPauses: limit,
    acceptPause: () => {
      calls.predicates++;
      return true;
    },
    answer: () => {
      calls.answers++;
      return true;
    },
    fresh: () => ({ executor: subject }),
  };
  const comparison = {
    ...spec,
    fresh: (arm) => ({ executor: arm === 'direct' ? direct : subject }),
    observe: (s) => s.sharedState,
    assertEqual: (a, b) => expect(a).toEqual(b),
  };
  return {
    subject,
    resumes,
    calls,
    spec,
    comparison,
    run: () => (port === 'fresh' ? runScenario(spec) : comparePauseResume(comparison)),
  };
}
it.each(['fresh', 'onController'])(
  'keeps zero budget private after an async %s method tries to raise it',
  async (port) => {
    const f = setup(port, 0);
    if (port === 'fresh')
      f.spec.fresh = async function () {
        await Promise.resolve();
        f.calls.receivers.push(this);
        if (this) this.maxPauses = 1;
        return { executor: f.subject };
      };
    else
      f.comparison.onController = async function () {
        await Promise.resolve();
        f.calls.receivers.push(this);
        if (this) this.maxPauses = 1;
      };
    try {
      await expect(f.run()).rejects.toMatchObject({ reason: 'declared-pause-limit-reached' });
      expect(f.calls.receivers).toEqual([undefined]);
      expect([f.calls.predicates, f.calls.answers, f.resumes.mock.calls.length]).toEqual([0, 0, 0]);
      expect(f.spec.maxPauses).toBe(0);
      expect(f.comparison.maxPauses).toBe(0);
    } finally {
      f.resumes.mockRestore();
    }
  },
);
it.each(['fresh', 'onController'])('allows one witnessed resume with an async %s positive twin', async (port) => {
  const f = setup(port, 1);
  if (port === 'fresh')
    f.spec.fresh = async function () {
      await Promise.resolve();
      f.calls.receivers.push(this);
      return { executor: f.subject };
    };
  else
    f.comparison.onController = async function () {
      await Promise.resolve();
      f.calls.receivers.push(this);
    };
  try {
    const result = await f.run(),
      run = port === 'fresh' ? result : result.run;
    expect(run.pauses).toBe(1);
    expect(f.calls.receivers).toEqual([undefined]);
    expect([f.calls.predicates, f.calls.answers, f.resumes.mock.calls.length]).toEqual([1, 1, 1]);
  } finally {
    f.resumes.mockRestore();
  }
});
it.each(['fresh', 'onController'])(
  'preserves an explicitly caller-bound %s receiver without lending it control',
  async (port) => {
    const f = setup(port, 0),
      owner = { maxPauses: 0 };
    const method = async function () {
      await Promise.resolve();
      this.maxPauses = 1;
      return { executor: f.subject };
    };
    if (port === 'fresh') f.spec.fresh = method.bind(owner);
    else f.comparison.onController = method.bind(owner);
    try {
      await expect(f.run()).rejects.toMatchObject({ reason: 'declared-pause-limit-reached' });
      expect(owner.maxPauses).toBe(1);
      expect(f.spec.maxPauses).toBe(0);
      expect(f.comparison.maxPauses).toBe(0);
      expect([f.calls.predicates, f.calls.answers, f.resumes.mock.calls.length]).toEqual([0, 0, 0]);
    } finally {
      f.resumes.mockRestore();
    }
  },
);
it.each(['fresh', 'onController'])('keeps an unguarded %s callback receiver error original', async (port) => {
  const f = setup(port, 0);
  let original, observed;
  const method = async function () {
    await Promise.resolve();
    try {
      this.maxPauses = 1;
    } catch (error) {
      original = error;
      throw error;
    }
    return { executor: f.subject };
  };
  if (port === 'fresh') f.spec.fresh = method;
  else f.comparison.onController = method;
  try {
    try {
      await f.run();
    } catch (error) {
      observed = error;
    }
    expect(original).toBeInstanceOf(TypeError);
    expect(observed).toBe(original);
    expect([f.calls.predicates, f.calls.answers, f.resumes.mock.calls.length]).toEqual([0, 0, 0]);
  } finally {
    f.resumes.mockRestore();
  }
});
