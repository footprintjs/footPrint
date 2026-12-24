/**
 * A step that calls `$break` and also asks a question. `$break` does not leave the function, so
 * `if (refused) scope.$break('no'); return question;` does both.
 *
 * Through 16.0.0 the step paused, and the break was forgotten, because no checkpoint holds one: after the answer the
 * next step ran. To drop the question instead is no better. In a mounted chart, or in a branch of a fork or selector,
 * `$break` ends only that part, so the step after it would run and nobody would have been asked.
 *
 * So the run stops with an error that names the step, wherever it stands. `keptError` and a fan-out that goes on
 * without a failed branch must let it through: kept or contained, the next step would run after all.
 *
 * Test type: scenario (both resume modes), boundary, security.
 */
import { describe, expect, it } from 'vitest';

import type { FlowChart } from '../../../src/index.js';
import { flowChart, FlowChartExecutor, interrupt } from '../../../src/index.js';
import { PauseSignal } from '../../../src/lib/pause/index.js';
import type { ResumeMode } from './resume-real-chart-fixture.js';

type S = Record<string, any>;
interface Gate {
  execute: (s: S) => unknown;
  resume: (s: S, answer: any) => void;
}

const REFUSED = /\[footprint\] stage '(\w+\/)*approve' called \$break and also asked a question\./;
const approval = { reason: 'Approve the payment?' };
const approvedBy = (s: S, answer: any) => {
  s.approvedBy = answer;
};
const pay = (s: S) => {
  s.paid = true;
};
const quiet = () => undefined;
const logger = { info: quiet, log: quiet, debug: quiet, error: quiet, warn: quiet };
const start = () => (flowChart<S>('In', () => undefined, 'in') as any).setLogger(logger);
const mount = (gate: Gate, also = (chart: any) => chart) =>
  also(flowChart<S>('Approve', gate as never, 'approve')).build() as FlowChart;

/** Every way one step can do both. Each is refused at its first question, or once the reviewer has said no. */
const WAYS: Record<string, { gate: Gate; answers: unknown[] }> = {
  'returns its question': {
    gate: {
      execute: (s) => {
        s.$break('refused');
        return approval;
      },
      resume: approvedBy,
    },
    answers: [],
  },
  'returns its question in a promise': {
    gate: {
      execute: async (s) => {
        await Promise.resolve();
        s.$break('refused');
        return approval;
      },
      resume: approvedBy,
    },
    answers: [],
  },
  'returns its question after a refusal': {
    gate: {
      execute: (s) => {
        if (interrupt(s as never, { reason: 'Is this customer allowed?' }) !== 'yes') s.$break('refused');
        return approval;
      },
      resume: approvedBy,
    },
    answers: ['no'],
  },
  // The step has settled the refusal in its state, so its next pass would not call `$break` again.
  'asks the next one with interrupt()': {
    gate: {
      execute: (s) => {
        if (s.allowed === undefined) {
          s.allowed = interrupt(s as never, { reason: 'Is this customer allowed?' });
          if (s.allowed !== 'yes') s.$break('refused');
        }
        s.note = interrupt(s as never, { reason: 'A note for the file?' });
        return approval;
      },
      resume: approvedBy,
    },
    answers: ['no'],
  },
  'asks with interrupt() in its `resume` handler': {
    gate: {
      execute: () => approval,
      resume: (s) => {
        s.$break('refused');
        interrupt(s as never, { reason: 'Why not?' });
      },
    },
    answers: ['no'],
  },
  'throws a PauseSignal of its own': {
    gate: {
      execute: (s) => {
        s.$break('refused');
        throw new PauseSignal(approval, 'approve');
      },
      resume: approvedBy,
    },
    answers: [],
  },
};

const kept = { catchError: { into: 'failure' } };
const PLACES: Record<string, (gate: Gate) => FlowChart> = {
  'the first step': (gate) =>
    (flowChart<S>('Approve', gate as never, 'approve') as any).addFunction('Pay', pay, 'pay').build(),
  'a step in a row': (gate) =>
    start().addPausableFunction('Approve', gate, 'approve').addFunction('Pay', pay, 'pay').build(),
  'a step with catchError': (gate) =>
    start()
      .addPausableFunction('Approve', gate, 'approve')
      .catchError(kept.catchError)
      .addFunction('Pay', pay, 'pay')
      .build(),
  "a decider's branch": (gate) =>
    start()
      .addDeciderFunction('Route', () => 'approve', 'route')
      .addPausableFunctionBranch('approve', 'Approve', gate)
      .addFunctionBranch('skip', 'Skip', () => undefined)
      .end()
      .addFunction('Pay', pay, 'pay')
      .build(),
  "a selector's branch": (gate) =>
    start()
      .addSelectorFunction('Who', () => ['approve', 'other'], 'who')
      .addPausableFunctionBranch('approve', 'Approve', gate)
      .addFunctionBranch('other', 'Other', () => undefined)
      .end()
      .addFunction('Pay', pay, 'pay')
      .build(),
  'a mounted chart': (gate) =>
    start().addSubFlowChartNext('review', mount(gate), 'Review').addFunction('Pay', pay, 'pay').build(),
  'a mounted chart that passes its break on': (gate) =>
    start()
      .addSubFlowChartNext('review', mount(gate), 'Review', { propagateBreak: true })
      .addFunction('Pay', pay, 'pay')
      .build(),
  'a mounted chart with catchError': (gate) =>
    start().addSubFlowChartNext('review', mount(gate), 'Review', kept).addFunction('Pay', pay, 'pay').build(),
  'a chart in a chart': (gate) =>
    start()
      .addSubFlowChartNext('outer', start().addSubFlowChartNext('review', mount(gate), 'Review').build(), 'Outer', kept)
      .addFunction('Pay', pay, 'pay')
      .build(),
  // The outside system may have been changed, so the step fails with an `UnknownEffectError` for any other reason.
  'a step that touches an outside system, side by side with another': (gate) =>
    start()
      .addSubFlowChart(
        'review',
        mount(gate, (chart) => chart.touches('bank', { idempotencyKey: () => 'order-7' })),
        'Review',
      )
      .addSubFlowChart('other', flowChart('Other', () => undefined, 'one').build(), 'Other')
      .addFunction('Pay', pay, 'pay')
      .build(),
  'charts side by side': (gate) =>
    start()
      .addSubFlowChart('review', mount(gate), 'Review')
      .addSubFlowChart('other', flowChart('Other', () => undefined, 'one').build(), 'Other')
      .addFunction('Pay', pay, 'pay')
      .build(),
};

/** Answers each question in turn, and says how the run ended. */
async function runTo(chart: FlowChart, mode: ResumeMode, answers: readonly unknown[]) {
  const errors: string[] = [];
  const breaks: unknown[] = [];
  const open = () => {
    const executor = new FlowChartExecutor(chart);
    executor.attachFlowRecorder({
      id: 'events',
      onError: (event) => {
        errors.push(event.message);
      },
      onBreak: (event) => {
        breaks.push(event.reason);
      },
    });
    return executor;
  };
  let executor = open();
  let failure: unknown;
  let result: any = await executor.run().catch((error: unknown) => {
    failure = error;
  });
  let asked = 0;
  for (; result?.paused === true && asked < answers.length; asked++) {
    const stop = executor.getCheckpoint()!;
    if (mode === 'cross') executor = open();
    result = await executor
      .resume(mode === 'cross' ? JSON.parse(JSON.stringify(stop)) : stop, answers[asked])
      .catch((error: unknown) => {
        failure = error;
      });
  }
  const state = executor.getSnapshot().sharedState as S;
  return { asked, paused: result?.paused === true, failure: failure as Error | undefined, errors, breaks, state };
}

describe.each(['same', 'cross'] as const)('a step that calls $break and also asks: %s', (mode) => {
  describe.each(Object.keys(WAYS))('it %s', (way) => {
    const { gate, answers } = WAYS[way];
    it.each(Object.keys(PLACES))('%s: the run stops with an error, and the next step does not run', async (place) => {
      const run = await runTo(PLACES[place](gate), mode, [...answers, 'maya', 'maya']);
      expect(run.failure?.message).toMatch(REFUSED);
      expect(run.asked, 'the question that came with the $break is not asked').toBe(answers.length);
      expect(run.paused).toBe(false);
      expect(run.errors[0]).toMatch(REFUSED);
      expect(run.state.paid).toBeUndefined();
      expect(run.state.failure, 'no catchError keeps it').toBeUndefined();
    });
  });

  // The engine makes the `$break` of a decider in another place. The refusal is in state, so a second pass would not
  // call it again.
  describe.each(['by the scope', 'by the callback'])('a step of another kind is no exception, %s', (by) => {
    const ask = (s: S, breakPipeline: () => void) => {
      if (s.refused === undefined) {
        s.refused = true;
        if (by === 'by the scope') s.$break('refused');
        else breakPipeline();
      }
      interrupt(s as never, approval);
    };
    const kinds: Record<string, (b: any) => any> = {
      'an ordinary step': (b) => b.addFunction('Approve', ask, 'approve'),
      'a streaming step': (b) => b.addStreamingFunction('Approve', ask, 'approve', 'tokens'),
      'a decider': (b) =>
        b
          .addDeciderFunction('Approve', (s: S, end: () => void) => ask(s, end) ?? 'yes', 'approve')
          .addFunctionBranch('yes', 'Yes', pay)
          .addFunctionBranch('no', 'No', () => undefined)
          .end(),
      'a selector': (b) =>
        b
          .addSelectorFunction('Approve', (s: S, end: () => void) => ask(s, end) ?? ['yes'], 'approve')
          .addFunctionBranch('yes', 'Yes', pay)
          .addFunctionBranch('no', 'No', () => undefined)
          .end(),
    };
    it.each(Object.keys(kinds))('%s, at the top and in a mounted chart', async (kind) => {
      const top = kinds[kind](start()).addFunction('Pay', pay, 'pay').build();
      const inner = kinds[kind](start()).build();
      const nested = start()
        .addSubFlowChartNext('review', inner, 'Review', kept)
        .addFunction('Pay', pay, 'pay')
        .build();
      for (const chart of [top, nested]) {
        const run = await runTo(chart, mode, ['maya']);
        expect(run.failure?.message).toMatch(REFUSED);
        expect(run.asked).toBe(0);
        expect(run.state.paid).toBeUndefined();
      }
    });
  });

  it('a branch of a per-item step is no exception', async () => {
    const { gate } = WAYS['returns its question'];
    const chart = start()
      .addParallelForEach('Each', 'each', {
        items: () => [1, 2],
        branch: () => mount(gate),
        maxBranches: 5,
        into: 'results',
      })
      .addFunction('Pay', pay, 'pay')
      .build();
    const run = await runTo(chart, mode, []);
    expect(run.failure?.message).toMatch(/stage 'each~0\/approve' called \$break and also asked a question\./);
    expect(run.state.paid).toBeUndefined();
  });

  it('the step is not tried again: it would only repeat its work', async () => {
    let calls = 0;
    const execute = (s: S) => {
      calls += 1;
      return WAYS['returns its question'].gate.execute(s);
    };
    const chart = start()
      .addPausableFunction('Approve', { execute, resume: approvedBy }, 'approve')
      .touches('bank', { idempotencyKey: () => 'order-7' })
      .retry({ attempts: 3 })
      .addFunction('Pay', pay, 'pay')
      .build();
    const run = await runTo(chart, mode, []);
    expect(run.failure?.message).toMatch(REFUSED);
    expect(calls).toBe(1);
  });

  it('a $break of an earlier attempt counts, as in any step', async () => {
    let attempts = 0;
    const execute = (s: S) => {
      attempts += 1;
      if (attempts > 1) return approval;
      s.$break('refused');
      throw new Error('once');
    };
    const gate = { execute, resume: approvedBy };
    const chart = (flowChart<S>('Approve', gate as never, 'approve', { retry: { attempts: 2 } }) as any)
      .setLogger(logger)
      .addFunction('Pay', pay, 'pay')
      .build();
    const run = await runTo(chart, mode, ['maya']);
    expect(attempts).toBe(2);
    expect(run.failure?.message).toMatch(REFUSED);
    expect(run.state.paid).toBeUndefined();
  });

  it.each([
    ['before any question', () => false, []],
    ['after an answer', (s: S) => interrupt(s as never, { reason: 'Is this customer allowed?' }) === 'yes', ['no']],
  ] as const)('what the error says to do ends the run without a question: %s', async (_name, isAllowed, answers) => {
    const gate = { execute: (s: S) => (isAllowed(s) ? approval : s.$break('refused')), resume: approvedBy };
    const run = await runTo(PLACES['a step in a row'](gate), mode, [...answers, 'maya']);
    expect(run).toMatchObject({ asked: answers.length, paused: false, failure: undefined, breaks: ['refused'] });
    expect(run.state).toEqual({});
  });

  it('a $break in the `resume` handler, with no question after it, ends the run', async () => {
    const gate = { execute: () => approval, resume: (s: S) => s.$break('refused') };
    const run = await runTo(PLACES['a step in a row'](gate), mode, ['no']);
    expect(run).toMatchObject({ asked: 1, paused: false, failure: undefined, breaks: ['refused'] });
    expect(run.state).toEqual({});
  });

  it('a step that calls $break only once its questions are answered is not refused', async () => {
    const execute = (s: S) => {
      s.first = interrupt(s as never, { reason: 'First?' });
      s.second = interrupt(s as never, { reason: 'Second?' });
      s.$break('done');
    };
    const run = await runTo(PLACES['a step in a row']({ execute, resume: approvedBy }), mode, [1, 2]);
    expect(run).toMatchObject({ asked: 2, paused: false, failure: undefined, breaks: ['done'] });
    expect(run.state).toEqual({ first: 1, second: 2 });
  });
});
