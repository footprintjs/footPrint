/**
 * PROPERTY — a pause inside a branch changes nothing about where the run writes, reads and stops.
 *
 * Random graphs of ONE level: chains of steps, forks, selectors and deciders nested up to three deep, with or without
 * a step after each, some steps asking (with `interrupt()`, by returning a question, or both in one step), some ending
 * their branch with `$break`, some mounting a sub-flowchart; the whole graph run once or twice through a loop, at the top or inside a mount. The paused run must end in the same
 * state (every namespace included), give the same value and break at the same steps as the run that never pauses.
 *
 * Every step keeps what it read from the steps before it under its own id, so a step that ran in the wrong place shows
 * twice: its own row is elsewhere, and the rows it read are missing.
 *
 * Left out, because a resume refuses it: two branches asking at once when one of them asks inside a dispatcher of its
 * own. {@link tame} keeps the first.
 */
import * as fc from 'fast-check';
import { expect, it } from 'vitest';

import type { FlowChart, StageNode } from '../../../src/index.js';
import { flowChart, FlowChartExecutor, interrupt } from '../../../src/index.js';
import { resumePropertyParameters } from './resume-property-config.js';
import type { ResumeMode } from './resume-real-chart-fixture.js';

type S = Record<string, any>;
interface Step {
  kind: 'stage' | 'mount' | 'fork' | 'selector' | 'decider';
  /** How many questions its function asks with `interrupt()`. */
  asks: number;
  /** Then it returns one more, which its `resume` handler answers. */
  gate: boolean;
  /** `$break`: before it returns that question (which then is not asked), or at its end. */
  breaks: false | 'early' | 'late';
  branches: Step[][];
}
interface Plan {
  steps: Step[];
  passes: number;
  mounted: boolean;
}

const { steps } = fc.letrec<{ steps: Step[]; step: Step; plain: Step; dispatcher: Step }>((tie) => ({
  steps: fc.array(tie('step'), { minLength: 1, maxLength: 3 }),
  step: fc.oneof({ maxDepth: 3, depthSize: 'small' }, tie('plain'), tie('dispatcher'), tie('dispatcher')),
  plain: fc.record({
    kind: fc.constantFrom('stage' as const, 'stage' as const, 'mount' as const),
    asks: fc.constantFrom(0, 1, 1, 2),
    gate: fc.constantFrom(false, false, true),
    breaks: fc.constantFrom(false as const, false as const, false as const, 'early' as const, 'late' as const),
    branches: fc.constant([]),
  }),
  dispatcher: fc.record({
    kind: fc.constantFrom('fork' as const, 'selector' as const, 'decider' as const),
    asks: fc.constant(0),
    gate: fc.constant(false),
    breaks: fc.constant(false as const),
    branches: fc.array(tie('steps'), { minLength: 1, maxLength: 3 }),
  }),
}));
const plans: fc.Arbitrary<Plan> = fc.record({
  steps: steps.map((all) => all.map(tame)),
  passes: fc.integer({ min: 1, max: 2 }),
  mounted: fc.boolean(),
});

const asking = (chain: Step[]): boolean =>
  chain.some((step) => step.asks > 0 || step.gate || step.branches.some(asking));
const asksDeeper = (chain: Step[]) => chain.some((step) => step.branches.some(asking));
const silent = (step: Step): Step => ({
  ...step,
  asks: 0,
  gate: false,
  branches: step.branches.map((chain) => chain.map(silent)),
});

function tame(step: Step): Step {
  const branches = step.branches.map((chain) => chain.map(tame));
  if (step.kind === 'decider' || !branches.some(asksDeeper)) return { ...step, branches };
  const first = branches.findIndex(asking);
  return { ...step, branches: branches.map((chain, i) => (i === first ? chain : chain.map(silent))) };
}

const answerTo = (reason: string) => `yes, ${reason}`;

/** One level by hand: the builder never nests a fork in a branch of the same graph, a caller can. */
function build(plan: Plan, answersAtOnce: boolean): FlowChart {
  const subflows: Record<string, { root: StageNode }> = {};
  const answers = (s: S, id: string, asks: number) =>
    Array.from({ length: asks }, (_, n) => {
      const reason = `${id} question ${n}`;
      return answersAtOnce ? answerTo(reason) : interrupt<string>(s as never, { reason });
    });

  /** `first`, then the step's own question when it has one, then `last` with its answer. */
  const asksAfter = (step: Step, id: string, first: (s: S) => unknown, last: (s: S, answer?: string) => void) => {
    const reason = `${id} gate`;
    if (step.gate && !answersAtOnce) {
      const fn = (s: S) => {
        first(s);
        return { reason };
      };
      return { fn, isPausable: true, resumeFn: last };
    }
    return {
      fn: (s: S) => {
        const gave = first(s);
        if (step.gate && step.kind === 'stage' && step.breaks === 'early') return { reason };
        last(s, step.gate ? answerTo(reason) : undefined);
        return gave;
      },
    };
  };

  const chain = (all: Step[], at: string, before: string[], end?: StageNode): StageNode | undefined => {
    if (all.length === 0) return end;
    const [step, ...rest] = all;
    const id = `${at}${all.length}`;
    const node: any = { id, name: id };
    const saw = (s: S) => before.map((key) => `${key}: ${s[key] ? `pass ${s[key].pass}` : 'not here'}`);
    // What the next step can read: this one's row, and the rows of its branches.
    const rows = [id, ...step.branches.map((branch, i) => `${id}-${i}-${branch.length}`)];
    if (step.kind === 'mount') {
      const inner = asksAfter(
        step,
        id,
        (s) => {
          s.answers = answers(s, id, step.asks);
        },
        (s, answer) => {
          s.gate = answer;
        },
      );
      subflows[id] = { root: { id: `${id}/in`, name: 'In', ...inner } as unknown as StageNode };
      Object.assign(node, {
        isSubflowRoot: true,
        subflowId: id,
        subflowName: id,
        subflowMountOptions: { outputMapper: (out: S) => ({ [id]: { answers: out.answers, gate: out.gate } }) },
      });
    } else {
      const branchIds = step.branches.map((branch, i) => `${id}-${i}-${branch.length}`);
      const first = (s: S) => {
        const given = answers(s, id, step.asks);
        s[id] = { pass: s.pass, saw: saw(s), given };
        if (step.breaks === 'early') s.$break(id);
        if (step.kind === 'decider') return branchIds[0];
        return step.kind === 'selector' ? branchIds : undefined;
      };
      const last = (s: S, answer?: string) => {
        if (step.gate) s[id] = { ...s[id], gate: answer };
        if (step.breaks === 'late') s.$break(id);
      };
      Object.assign(node, asksAfter(step, id, first, last));
      if (step.kind === 'decider') node.deciderFn = true;
      if (step.kind === 'selector') node.selectorFn = true;
      if (step.branches.length > 0) {
        node.children = step.branches.map((branch, i) => ({
          ...chain(branch, `${id}-${i}-`, [id]),
          ...(step.kind !== 'fork' && { branchId: branchIds[i] }),
        }));
      }
    }
    node.next = chain(rest, at, rows, end);
    return node;
  };

  const head = { id: 'head', name: 'Head', isLoopRef: true };
  const again = {
    id: 'again',
    name: 'Again',
    fn: (s: S) => (s.pass < plan.passes ? 'more' : 'stop'),
    deciderFn: true,
    children: [
      { id: 'more', branchId: 'more', name: 'More', fn: () => undefined, next: head },
      { id: 'stop', branchId: 'stop', name: 'Stop', fn: () => 'stopped' },
    ],
  };
  const root = {
    id: 'head',
    name: 'Head',
    fn: (s: S) => {
      s.pass = (s.pass ?? 0) + 1;
    },
    next: chain(plan.steps, 's', [], plan.passes > 1 ? (again as unknown as StageNode) : undefined),
  };
  const { scopeFactory } = flowChart('Any', () => undefined, 'any').build();
  const chart = { root, stageMap: new Map(), subflows, scopeFactory } as unknown as FlowChart;
  if (!plan.mounted) return chart;
  return flowChart('Top', () => undefined, 'top')
    .addSubFlowChartNext('sf', chart, 'Sf', { outputMapper: (out: S) => ({ out }) })
    .build();
}

async function finish(plan: Plan, mode: ResumeMode, answersAtOnce: boolean) {
  const breaks: string[] = [];
  const open = () => {
    const executor = new FlowChartExecutor(build(plan, answersAtOnce));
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
  for (; result?.paused === true; pauses++) {
    if (pauses > 200) throw new Error('the run never ends');
    const checkpoint = executor.getCheckpoint()!;
    if (mode === 'cross') executor = open();
    result = await executor.resume(
      mode === 'cross' ? JSON.parse(JSON.stringify(checkpoint)) : checkpoint,
      answerTo((checkpoint.pauseData as { reason: string }).reason),
    );
  }
  return { pauses, gave: { result, breaks: breaks.sort(), state: executor.getSnapshot().sharedState } };
}

for (const mode of ['same', 'cross'] as const) {
  // The seed is in the name, so a failure can be run again (RESUME_PROPERTY_SEED).
  const parameters = resumePropertyParameters(process.env);
  it(`a run that paused inside its branches ends as the run that never paused: ${mode}-executor (seed ${parameters.seed})`, async () => {
    let paused = 0;
    await fc.assert(
      fc.asyncProperty(plans, async (plan) => {
        const straight = await finish(plan, mode, true);
        const resumed = await finish(plan, mode, false);
        paused += resumed.pauses;
        expect(straight.pauses).toBe(0);
        expect(resumed.gave).toEqual(straight.gave);
      }),
      parameters,
    );
    if (parameters.numRuns > 1) expect(paused, 'the charts really pause').toBeGreaterThan(100);
  }, 60_000);
}
