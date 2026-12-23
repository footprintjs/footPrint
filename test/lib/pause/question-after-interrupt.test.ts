/**
 * One step that asks both ways: `interrupt()` in its `execute`, and then the question `execute` returns, which its
 * `resume` handler answers. It is an approval step that must first learn what is to be approved.
 *
 * Through 16.0.0 only the first question was asked. The resume ran `execute` again, as it should, but took no notice
 * of what it returned: the run went on, `resume` was never called, and the step after it worked without its approval.
 *
 * Every placement in a graph is covered by resume-in-branch.property.test.ts (its `gate`). Here are the doors a caller
 * uses, and what each saved stop says.
 *
 * Test type: scenario (both resume modes), boundary, security.
 */
import { describe, expect, it } from 'vitest';

import type { FlowChart, FlowchartCheckpoint } from '../../../src/index.js';
import { flowChart, FlowChartExecutor, interrupt } from '../../../src/index.js';
import type { ResumeMode } from './resume-real-chart-fixture.js';

type S = Record<string, any>;

const HOW_MUCH = { reason: 'How much?' };
const approve = (amount: unknown) => ({ reason: `Pay ${amount}?` });

/** Asks for the amount, then for the approval of that amount. */
const handler = {
  execute: (s: S): unknown => {
    s.amount = interrupt<number>(s as never, HOW_MUCH);
    return approve(s.amount);
  },
  resume: (s: S, answer: any) => {
    s.approvedBy = answer;
  },
};
const pay = (s: S) => {
  s.paid = `${s.amount} by ${s.approvedBy}`;
};
const start = () => flowChart<S>('In', () => undefined, 'in') as any;

/** Answer each question in turn until the run ends or the answers do. */
async function answerAll(chart: FlowChart, mode: ResumeMode, answers: unknown[]) {
  const events: unknown[] = [];
  const breaks: unknown[] = [];
  const open = () => {
    const executor = new FlowChartExecutor(chart);
    executor.attachCombinedRecorder({
      id: 'events',
      onPause: (event: any) => {
        if (event.channel === 'flow') events.push(event.pauseData);
      },
      onBreak: (event: any) => {
        breaks.push(event.reason);
      },
    } as never);
    return executor;
  };
  let executor = open();
  let result: any = await executor.run();
  const stops: FlowchartCheckpoint[] = [];
  for (const answer of [...answers]) {
    if (result?.paused !== true) break;
    const stop = executor.getCheckpoint()!;
    stops.push(stop);
    if (mode === 'cross') executor = open();
    result = await executor.resume(mode === 'cross' ? JSON.parse(JSON.stringify(stop)) : stop, answer);
  }
  const paused = result?.paused === true;
  if (paused) stops.push(executor.getCheckpoint()!);
  return {
    asked: stops.map((stop) => stop.pauseData),
    stops,
    events,
    breaks,
    paused,
    state: executor.getSnapshot().sharedState as S,
  };
}

const child = () => flowChart<S>('Approve', handler as never, 'approve').build();
const mounted = (id: string) => [id, child(), id, { outputMapper: (out: S) => ({ [id]: out }) }] as const;

const PLACES: Record<string, () => FlowChart> = {
  'the first step': () =>
    (flowChart<S>('Approve', handler as never, 'approve') as any).addFunction('Pay', pay, 'pay').build(),
  'a step in a row': () =>
    start().addPausableFunction('Approve', handler, 'approve').addFunction('Pay', pay, 'pay').build(),
  "a decider's branch": () =>
    start()
      .addDeciderFunction('Route', () => 'approve', 'route')
      .addPausableFunctionBranch('approve', 'Approve', handler)
      .addFunctionBranch('skip', 'Skip', () => undefined)
      .setDefault('skip')
      .end()
      .addFunction('Pay', pay, 'pay')
      .build(),
};

describe.each(['same', 'cross'] as const)(
  'a step that asks with interrupt() and then returns a question: %s',
  (mode) => {
    it.each(Object.keys(PLACES))('%s asks both, and the next step runs after the second answer', async (place) => {
      const before = await answerAll(PLACES[place](), mode, [4200]);
      expect(before.asked).toEqual([HOW_MUCH, approve(4200)]);
      expect(before.paused).toBe(true);
      expect(before.state.paid, 'nothing is paid while the approval is open').toBeUndefined();

      const run = await answerAll(PLACES[place](), mode, [4200, 'maya']);
      expect(run.asked).toEqual([HOW_MUCH, approve(4200)]);
      expect(run.events).toEqual(run.asked);
      expect(run.paused).toBe(false);
      expect(run.state).toEqual({ amount: 4200, approvedBy: 'maya', paid: '4200 by maya' });
    });

    it('two mounted charts side by side ask two questions each, and none is lost', async () => {
      const chart = start()
        .addSubFlowChart(...mounted('left'))
        .addSubFlowChart(...mounted('right'))
        .addFunction(
          'Pay',
          (s: S) => {
            s.paid = [s.left, s.right].map(({ amount, approvedBy }) => `${amount} by ${approvedBy}`);
          },
          'pay',
        )
        .build();
      const run = await answerAll(chart, mode, [1, 'maya', 2, 'noor']);
      expect(run.asked).toEqual([HOW_MUCH, approve(1), HOW_MUCH, approve(2)]);
      expect(run.paused).toBe(false);
      expect(run.state.paid).toEqual(['1 by maya', '2 by noor']);
    });

    it('a chart mounted in a mounted chart asks both', async () => {
      const middle = start()
        .addSubFlowChartNext(...mounted('inner'))
        .build();
      const chart = start()
        .addSubFlowChartNext('outer', middle, 'Outer', { outputMapper: (out: S) => out.inner })
        .addFunction('Pay', pay, 'pay')
        .build();
      const run = await answerAll(chart, mode, [4200, 'maya']);
      expect(run.asked).toEqual([HOW_MUCH, approve(4200)]);
      expect(run.state).toMatchObject({ paid: '4200 by maya' });
    });

    it('several questions with interrupt() come first, then the returned one', async () => {
      const chart = start()
        .addPausableFunction(
          'Approve',
          {
            execute: (s: S) => {
              s.amount = interrupt(s as never, HOW_MUCH);
              s.to = interrupt(s as never, { reason: 'To whom?' });
              return approve(`${s.amount} to ${s.to}`);
            },
            resume: handler.resume,
          },
          'approve',
        )
        .build();
      const run = await answerAll(chart, mode, [4200, 'acme', 'maya']);
      expect(run.asked).toEqual([HOW_MUCH, { reason: 'To whom?' }, approve('4200 to acme')]);
      expect(run.state).toEqual({ amount: 4200, to: 'acme', approvedBy: 'maya' });
    });

    it('a step that returns nothing after its interrupt() has no second question', async () => {
      const chart = start()
        .addPausableFunction(
          'Approve',
          {
            execute: (s: S) => {
              s.amount = interrupt(s as never, HOW_MUCH);
              return s.amount > 100 ? approve(s.amount) : undefined;
            },
            resume: handler.resume,
          },
          'approve',
        )
        .addFunction('Pay', pay, 'pay')
        .build();
      const run = await answerAll(chart, mode, [50]);
      expect(run.asked).toEqual([HOW_MUCH]);
      expect(run.state).toEqual({ amount: 50, paid: '50 by undefined' });
    });

    it.each([null, false, 0, ''])(
      'a returned %j is a question too, as it is without an interrupt()',
      async (question) => {
        const chart = start()
          .addPausableFunction(
            'Approve',
            {
              execute: (s: S) => {
                s.amount = interrupt(s as never, HOW_MUCH);
                return question;
              },
              resume: handler.resume,
            },
            'approve',
          )
          .build();
        const run = await answerAll(chart, mode, [1, 'maya']);
        expect(run.asked).toEqual([HOW_MUCH, question]);
        expect(run.state.approvedBy).toBe('maya');
      },
    );

    it('a loop back to the step asks both again', async () => {
      const chart = start()
        .addPausableFunction('Approve', handler, 'approve')
        .addDeciderFunction('Check', (s: S) => (s.approvedBy === 'maya' ? 'pay' : 'again'), 'check')
        .addFunctionBranch('again', 'Again', () => undefined, 'again', { loopTo: 'approve' })
        .addFunctionBranch('pay', 'Pay', pay)
        .end()
        .build();
      const run = await answerAll(chart, mode, [1, 'eve', 2, 'maya']);
      expect(run.asked).toEqual([HOW_MUCH, approve(1), HOW_MUCH, approve(2)]);
      expect(run.state.paid).toBe('2 by maya');
    });

    it("a `resume` handler that asks with interrupt() has not approved: the step's own question comes again", async () => {
      const chart = start()
        .addPausableFunction(
          'Approve',
          {
            execute: (s: S) => {
              s.amount = 4200;
              return approve(s.amount);
            },
            resume: (s: S, answer: any) => {
              if (answer !== 'maya') interrupt(s as never, { reason: `${answer} may not approve` });
              s.approvedBy = answer;
            },
          },
          'approve',
        )
        .addFunction('Pay', pay, 'pay')
        .build();
      const run = await answerAll(chart, mode, ['eve', 'eve again']);
      expect(run.asked).toEqual([approve(4200), { reason: 'eve may not approve' }, approve(4200)]);
      expect(run.paused).toBe(true);
      expect(run.state.paid).toBeUndefined();

      const approved = await answerAll(chart, mode, ['eve', 'ok', 'maya']);
      expect(approved.paused).toBe(false);
      expect(approved.state).toEqual({ amount: 4200, approvedBy: 'maya', paid: '4200 by maya' });
    });

    it.each([
      ['after an answer', (s: S) => interrupt(s as never, { reason: 'Is this customer allowed?' }) === 'yes'],
      ['without a question before it', () => false],
    ])('a step that calls $break %s asks nothing more, and the run ends there', async (_name, isAllowed) => {
      const chart = start()
        .addPausableFunction(
          'Approve',
          {
            execute: (s: S) => {
              if (!isAllowed(s)) s.$break('refused');
              return approve(4200);
            },
            resume: handler.resume,
          },
          'approve',
        )
        .addFunction('Pay', pay, 'pay')
        .build();
      const run = await answerAll(chart, mode, ['no', 'maya']);
      expect(run.asked).not.toContainEqual(approve(4200));
      expect(run.breaks).toEqual(['refused']);
      expect(run.paused).toBe(false);
      expect(run.state).toEqual({});
    });

    it('a $break holds when a later attempt of the step returns the question, as in any step', async () => {
      let attempts = 0;
      const approval = {
        execute: (s: S) => {
          attempts += 1;
          if (attempts > 1) return approve(4200);
          s.$break('refused');
          throw new Error('once');
        },
        resume: handler.resume,
      };
      const chart = (flowChart<S>('Approve', approval as never, 'approve', { retry: { attempts: 2 } }) as any)
        .addFunction('Pay', pay, 'pay')
        .build();
      const run = await answerAll(chart, mode, ['maya']);
      expect(attempts).toBe(2);
      expect(run.breaks).toEqual(['refused']);
      expect(run.state).toEqual({});
    });

    it('the stop of the second question is that of any returned question', async () => {
      const { stops } = await answerAll(PLACES['a step in a row'](), mode, [4200]);
      expect(stops[0].pausedBy).toBe('interrupt');
      expect(stops[1]).not.toHaveProperty('pausedBy');
      expect(stops[1]).not.toHaveProperty('answeredQuestions');
      expect(stops[1].sharedState).toEqual({ amount: 4200 });
    });
  },
);

it('a stop saved by 16.0.0 after an interrupt() asks for the approval too', async () => {
  const stored = JSON.parse(
    '{"checkpointVersion":2,"sharedState":{},"pausedStageId":"approve","pausedExecution":{"runId":' +
      '"1798062770052-0000000001","runtimeStageId":"approve#1"},"subflowPath":[],"pauseData":{"reason":"How much?"},' +
      '"subflowStates":{},"executionCount":2,"visitCounts":{"in":1,"approve":1},"pausedBy":"interrupt",' +
      '"pausedAt":1798062770055}',
  );
  const executor = new FlowChartExecutor(PLACES['a step in a row']());
  expect(await executor.resume(stored, 4200)).toMatchObject({ paused: true });
  expect(executor.getCheckpoint()!.pauseData).toEqual(approve(4200));
  await executor.resume(executor.getCheckpoint()!, 'maya');
  expect(executor.getSnapshot().sharedState).toEqual({ amount: 4200, approvedBy: 'maya', paid: '4200 by maya' });
});
