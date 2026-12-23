/**
 * A resume that goes on INSIDE a branch of a fork or selector.
 *
 * On a run each branch has a place of its own: its steps write under `runs.<branch id>`, and a `$break` there ends
 * that branch. The step after the fan-out is back in the fan-out's place. A resume enters at the paused branch, so it
 * must set the same place up again: a paused-and-resumed run gives what the run without a pause gives.
 *
 * Until 16.0.0 a resumed branch wrote over its parent's values, `runs.<branch id>` stayed empty, and a `$break` after
 * the answer ended the whole run, so the step after the fan-out never ran.
 *
 * Every chart here is built twice: `ask` true asks and is resumed, `ask` false takes the answer at once.
 *
 * Test type: scenario (both resume modes), and unit for the walk's order.
 */
import { SharedMemory } from 'foottrace/write';
import { describe, expect, it, vi } from 'vitest';

import type { StageNode } from '../../../src/advanced.js';
import type { FlowChart, TraversalContext } from '../../../src/index.js';
import { flowChart, FlowChartExecutor, interrupt } from '../../../src/index.js';
import { walkResumedLevel } from '../../../src/lib/engine/handlers/resumedBranch.js';
import { StageContext } from '../../../src/lib/memory/StageContext.js';
import { PauseSignal } from '../../../src/lib/pause/types.js';
import type { ResumeMode } from './resume-real-chart-fixture.js';

type S = any;
type Build = (ask: (s: S, question?: string) => string) => FlowChart;

const asks = (s: S, question = 'q') => interrupt<string>(s, question);
const answersAtOnce = () => 'yes';

async function finish(chart: () => FlowChart, mode: ResumeMode) {
  const breaks: string[] = [];
  const open = () => {
    const executor = new FlowChartExecutor(chart());
    executor.attachFlowRecorder({
      id: 'breaks',
      onBreak: (event) => {
        breaks.push(event.stageName);
      },
    });
    return executor;
  };
  let executor = open();
  let result: any = await executor.run();
  let pauses = 0;
  for (; result?.paused === true && pauses < 9; pauses++) {
    const checkpoint = executor.getCheckpoint()!;
    if (mode === 'cross') executor = open();
    result = await executor.resume(mode === 'cross' ? JSON.parse(JSON.stringify(checkpoint)) : checkpoint, 'yes');
  }
  return { result, breaks, pauses, state: executor.getSnapshot().sharedState as Record<string, any> };
}

/** The run that asked and was resumed, checked against the run that never paused. */
async function resumed(build: Build, mode: ResumeMode, pauses = 1) {
  const straight = await finish(() => build(answersAtOnce), mode);
  const { pauses: asked, ...run } = await finish(() => build(asks), mode);
  expect(straight.pauses).toBe(0);
  expect(asked).toBe(pauses);
  expect(run).toEqual({ result: straight.result, breaks: straight.breaks, state: straight.state });
  return run;
}

const seed = () =>
  flowChart(
    'Seed',
    (s: S) => {
      s.k = 'parent';
    },
    'seed',
  ) as any;
const joined = (b: any): FlowChart =>
  b
    .addFunction(
      'Join',
      (s: S) => {
        s.joinSaw = s.k;
      },
      'join',
    )
    .build();
const beside = {
  id: 'beside',
  name: 'Beside',
  fn: (s: S) => {
    s.r = 1;
  },
};
const stage = (id: string, fn: (s: S) => unknown) => ({ id, name: id, fn });

describe.each<ResumeMode>(['same', 'cross'])('a resumed branch keeps its own place — %s-executor', (mode) => {
  it('a fork child writes under runs.<child>, and the join reads the parent’s value', async () => {
    const run = await resumed(
      (ask) =>
        joined(
          seed().addListOfFunction([
            stage('left', (s) => {
              s.k = ask(s);
            }),
            beside,
          ]),
        ),
      mode,
    );

    expect(run.state).toEqual({ k: 'parent', runs: { left: { k: 'yes' }, beside: { r: 1 } }, joinSaw: 'parent' });
  });

  it('a selected branch does too', async () => {
    const run = await resumed(
      (ask) =>
        joined(
          seed()
            .addSelectorFunction('Pick', () => ['left', 'beside'], 'pick')
            .addFunctionBranch('left', 'Left', (s: S) => {
              s.k = ask(s);
            })
            .addFunctionBranch('beside', 'Beside', beside.fn)
            .end(),
        ),
      mode,
    );

    expect(run.state).toMatchObject({ k: 'parent', runs: { left: { k: 'yes' } }, joinSaw: 'parent' });
  });

  it('a decider’s branch has no place of its own: it writes where the decider does', async () => {
    const run = await resumed(
      (ask) =>
        joined(
          seed()
            .addDeciderFunction('Pick', () => 'left', 'pick')
            .addFunctionBranch('left', 'Left', (s: S) => {
              s.k = ask(s);
            })
            .addFunctionBranch('other', 'Other', () => undefined)
            .end(),
        ),
      mode,
    );

    expect(run.state).toEqual({ k: 'yes', joinSaw: 'yes' });
  });

  it('the resume half reads what its branch wrote before the question', async () => {
    const chart = () =>
      joined(
        seed()
          .addSelectorFunction('Pick', () => ['review'], 'pick')
          .addPausableFunctionBranch('review', 'Review', {
            execute: (s: S) => {
              s.k = 'draft';
              return { question: 'q' };
            },
            resume: (s: S, answer: string) => {
              s.k = `${s.k} ${answer}`;
            },
          })
          .end(),
      );

    const { state } = await finish(chart, mode);

    expect(state).toEqual({ k: 'parent', runs: { review: { k: 'draft yes' } }, joinSaw: 'parent' });
  });

  it('a $break after the answer ends the branch alone: the join runs', async () => {
    const run = await resumed(
      (ask) =>
        joined(
          seed().addListOfFunction([
            stage('left', (s) => {
              s.k = ask(s);
              s.$break('enough');
            }),
            beside,
          ]),
        ),
      mode,
    );

    expect(run.breaks).toEqual(['left']);
    expect(run.state.joinSaw).toBe('parent');
  });

  it('a $break in the step after the fan-out still ends the run', async () => {
    const run = await resumed(
      (ask) =>
        seed()
          .addListOfFunction([
            stage('left', (s) => {
              s.k = ask(s);
            }),
            beside,
          ])
          .addFunction('Join', (s: S) => s.$break('done'), 'join')
          .addFunction(
            'Never',
            (s: S) => {
              s.never = true;
            },
            'never',
          )
          .build(),
      mode,
    );

    expect(run.breaks).toEqual(['Join']);
    expect(run.state).not.toHaveProperty('never');
  });

  it('siblings asked one after the other each write in their own place', async () => {
    const run = await resumed(
      (ask) =>
        joined(
          seed().addListOfFunction([
            stage('left', (s) => {
              s.k = `left ${ask(s, 'l')}`;
            }),
            stage('right', (s) => {
              s.k = `right ${ask(s, 'r')}`;
            }),
          ]),
        ),
      mode,
      2,
    );

    expect(run.state.runs).toEqual({ left: { k: 'left yes' }, right: { k: 'right yes' } });
    expect(run.state.joinSaw).toBe('parent');
  });

  it('a fan-out with nothing after it gives the table of its branches', async () => {
    const run = await resumed(
      (ask) =>
        seed()
          .addListOfFunction([
            stage('left', (s) => {
              s.k = ask(s);
              return 'L';
            }),
            beside,
          ])
          .build(),
      mode,
    );

    expect(run.result).toMatchObject({ left: { result: 'L', isError: false }, beside: { isError: false } });
    expect(run.state.k).toBe('parent');
  });

  it('inside a sub-flowchart the branch has its place in the sub-flowchart’s own state', async () => {
    const run = await resumed((ask) => {
      const inner = joined(
        seed().addListOfFunction([
          stage('left', (s) => {
            s.k = ask(s);
          }),
          beside,
        ]),
      );
      return seed()
        .addSubFlowChartNext('sf', inner, 'Inner', { outputMapper: (o: S) => ({ inner: o }) })
        .build();
    }, mode);

    expect(run.state.inner).toMatchObject({ k: 'parent', runs: { 'sf/left': { k: 'yes' } }, joinSaw: 'parent' });
  });

  it('a mounted sub-flowchart still hands its result to the parent', async () => {
    const run = await resumed((ask) => {
      const inner = flowChart(
        'In',
        (s: S) => {
          s.k = ask(s);
        },
        'in',
      ).build();
      const mounts = seed().addSubFlowChart('sf', inner, 'SF', { outputMapper: (o: S) => ({ k: o.k }) });
      return joined(mounts.addSubFlowChart('sg', flowChart('In', () => undefined, 'in').build(), 'SG'));
    }, mode);

    expect(run.state).toEqual({ k: 'yes', joinSaw: 'yes' });
  });

  it('so does a sub-flowchart that the resumed branch returns', async () => {
    const run = await resumed((ask) => {
      const returned = flowChart(
        'In',
        (s: S) => {
          s.made = 'inside';
        },
        'in',
      ).build();
      const left = stage('left', (s) => {
        s.k = ask(s);
        return {
          id: 'left',
          name: 'left',
          isSubflowRoot: true,
          subflowId: 'made',
          subflowDef: returned,
          subflowMountOptions: { outputMapper: (o: S) => ({ made: o.made }) },
        };
      });
      return joined(seed().addListOfFunction([left, beside]));
    }, mode);

    expect(run.state).toMatchObject({ k: 'parent', made: 'inside', runs: { left: { k: 'yes' } } });
  });

  it('a loop that passes the fan-out again finds the same places every time', async () => {
    const run = await resumed(
      (ask) =>
        (
          flowChart(
            'Head',
            (s: S) => {
              s.pass = (s.pass ?? 0) + 1;
            },
            'head',
          ) as any
        )
          .addListOfFunction([
            stage('left', (s) => {
              s.seen = [...(s.seen ?? []), `${s.pass} ${ask(s)}`];
            }),
            stage('right', (s) => {
              s.r = s.pass;
            }),
          ])
          .addDeciderFunction('Again', (s: S) => (s.pass < 3 ? 'more' : 'stop'), 'again')
          .addFunctionBranch('more', 'More', () => undefined, undefined, { loopTo: 'head' })
          .addFunctionBranch('stop', 'Stop', (s: S) => {
            s.done = true;
          })
          .end()
          .build(),
      mode,
      3,
    );

    expect(run.state).toEqual({
      pass: 3,
      runs: { left: { seen: ['1 yes', '2 yes', '3 yes'] }, right: { r: 3 } },
      done: true,
    });
  });

  it.each([
    ['alone', 'runs.review.approved'],
    ['mounted as `sf`', 'runs.sf/review.approved'],
  ])('where the step after the fan-out finds the answer, for a chart %s', async (where, path) => {
    const mount = (chart: FlowChart): FlowChart =>
      where === 'alone'
        ? chart
        : (seed()
            .addSubFlowChartNext('sf', chart, 'Sub', { outputMapper: (s: S) => ({ read: s.read, saw: s.saw }) })
            .build() as FlowChart);
    const answer = (ask: (s: S) => string) => (s: S) => {
      s.approved = ask(s);
    };
    const pick = () =>
      flowChart('In', () => undefined, 'in').addSelectorFunction('Pick', () => ['review', 'b'], 'pick');
    const after = (s: S) => {
      s.read = s.$read(path);
      s.saw = s.approved;
    };
    const asStage = await resumed(
      (ask) =>
        mount(
          pick()
            .addFunctionBranch('review', 'Review', answer(ask))
            .addFunctionBranch('b', 'B', () => undefined)
            .end()
            .addFunction('After', after, 'after')
            .build(),
        ),
      mode,
    );
    expect(asStage.state).toMatchObject({ read: 'yes' });
    expect(asStage.state.saw).toBeUndefined();

    // As a mounted sub-flow with an outputMapper the branch gives it back under one name, wherever the chart runs.
    const asMount = await resumed(
      (ask) =>
        mount(
          pick()
            .addSubFlowChartBranch('review', flowChart('Ask', answer(ask), 'ask').build(), 'Review', {
              outputMapper: (s: S) => ({ approved: s.approved }),
            })
            .addFunctionBranch('b', 'B', () => undefined)
            .end()
            .addFunction('After', after, 'after')
            .build(),
        ),
      mode,
    );
    expect(asMount.state).toMatchObject({ saw: 'yes' });
  });

  it.each(['at the top', 'inside a sub-flowchart'])(
    'the move to the step after the fan-out says which step it comes from, %s',
    async (where) => {
      const fork = (first: any) =>
        first.addListOfFunction([
          stage('left', (s) => {
            interrupt(s, 'q');
          }),
          beside,
        ]);
      const inside = where === 'inside a sub-flowchart';
      const place = (chart: FlowChart): FlowChart =>
        inside ? (seed().addSubFlowChartNext('sf', chart, 'Sub').build() as FlowChart) : chart;
      const joins = () => place(joined(fork(flowChart('In', () => undefined, 'in'))));
      const loops = () => {
        const first = flowChart(
          'In',
          (s: S) => {
            s.pass = (s.pass ?? 0) + 1;
            if (s.pass > 1) s.$break();
          },
          'in',
        );
        return place(fork(first).loopTo('in').build());
      };
      for (const [chart, move] of [
        [joins, 'onNext'],
        [loops, 'onLoop'],
      ] as const) {
        const paused = new FlowChartExecutor(chart());
        await paused.run();
        const executor = mode === 'same' ? paused : new FlowChartExecutor(chart());
        const ran: TraversalContext[] = [];
        const moves: TraversalContext[] = [];
        executor.attachFlowRecorder({
          id: 'who',
          onStageExecuted: (event) => ran.push(event.traversalContext!),
          [move]: (event: { traversalContext: TraversalContext }) => moves.push(event.traversalContext),
        });
        await executor.resume(JSON.parse(JSON.stringify(paused.getCheckpoint())), 'yes');

        const left = inside ? 'sf/left' : 'left';
        const itself = ran.find(({ stageId }) => stageId === left)!;
        expect(itself).toMatchObject({ subflowPath: left, subflowId: inside ? 'sf' : undefined });
        expect(moves[0]).toEqual(itself);
      }
    },
  );
});

describe('walkResumedLevel — the branch first, then what follows each fan-out, outward', () => {
  const node = (id: string): StageNode => ({ id, name: id });
  const from = node('fan-out');
  const around = (id: string, next?: StageNode, failFast = false) => ({
    id,
    branch: { id: `${id}-branch`, name: 'Branch' },
    failFast,
    ...(next && { join: { from, next } }),
  });

  function walker(outcome: (id: string, flag: { shouldBreak: boolean }) => unknown = (id) => id) {
    const steps: string[] = [];
    const flags: object[] = [];
    return {
      steps,
      flags,
      run: async (at: StageNode, _context: unknown, flag: { shouldBreak: boolean }, branchPath?: string) => {
        steps.push(`${at.id}@${branchPath}`);
        flags.push(flag);
        return outcome(at.id, flag);
      },
      moveOn: ({ next }: { next: StageNode }, last: StageContext, branchPath: string) => ({
        node: next,
        context: last.createNext(branchPath, next.name, next.id),
      }),
      branchFailed: vi.fn(),
      askWaiting: vi.fn(() => new PauseSignal('next question', 'sibling')),
    };
  }
  const frame = () => new StageContext('a', 'Entry', 'entry', new SharedMemory());
  const branch = { path: 'a', fanOuts: [around('f1', node('inner-join')), around('f2'), around('f3', node('join'))] };

  it('steps inside a branch run under its path with a break flag of their own; the last ones are the level’s', async () => {
    const breakFlag = { shouldBreak: false };
    const w = walker((id, flag) => {
      if (id !== 'join') flag.shouldBreak = true;
      return id;
    });

    const level = { entry: node('entry'), context: frame(), breakFlag, branch, waiting: undefined, tables: undefined };
    await expect(walkResumedLevel(level, w as never)).resolves.toBe('join');

    expect(w.steps).toEqual(['entry@a', 'inner-join@a', 'join@']);
    expect(new Set(w.flags).size).toBe(3);
    expect(w.flags[2]).toBe(breakFlag);
    expect(breakFlag.shouldBreak).toBe(false);
  });

  it('while a sibling waits, nothing after the fan-out runs: its question is asked', async () => {
    const w = walker();
    const waiting = [
      { pause: { pausedStageId: 'sibling', subflowPath: [], subflowStates: {} }, level: 0, stageName: 's' },
    ];
    const level = { entry: node('entry'), context: frame(), breakFlag: { shouldBreak: false }, branch, waiting };

    await expect(walkResumedLevel({ ...level, tables: undefined } as never, w as never)).rejects.toMatchObject({
      stageId: 'sibling',
    });
    expect(w.steps).toEqual(['entry@a']);
  });

  it('a level in no branch is walked in its own place', async () => {
    const w = walker();
    const breakFlag = { shouldBreak: false };
    const level = { entry: node('entry'), context: frame(), breakFlag, branch: undefined, waiting: undefined };

    await walkResumedLevel({ ...level, tables: undefined }, w as never);

    expect(w.steps).toEqual(['entry@']);
    expect(w.flags).toEqual([breakFlag]);
  });
});
