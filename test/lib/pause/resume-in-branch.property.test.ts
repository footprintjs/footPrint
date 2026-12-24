/**
 * PROPERTY — a pause inside a branch changes nothing about where the run writes, reads and stops.
 *
 * Random graphs of ONE level: chains of steps, forks, selectors and deciders nested up to three deep, with or without
 * a step after each, and per-item steps whose items are such graphs again; some steps asking (with `interrupt()`, by
 * returning a question, or both in one step), some refusing an answer first, some failing (they throw, or write a value
 * that cannot be stored), some ending their branch with `$break`, some mounting a sub-flowchart; the whole graph run
 * once or twice through a loop, at the top or inside a mount. The paused run must end in the same state (every
 * namespace included), give the same value or fail with the same error of the same step, and break at the same steps as
 * the run that never pauses.
 *
 * Every step keeps what it read from the steps before it under its own id, so a step that ran in the wrong place shows
 * twice: its own row is elsewhere, and the rows it read are missing.
 *
 * And PROPERTY — a step that calls `$break` and also asks stops the run, wherever it stands: one step of such a graph
 * does both, and no step after it runs.
 *
 * Left out, because a resume refuses it: two branches asking at once when one of them asks inside a dispatcher of its
 * own. And, because the run itself is a race then: a `failFast` fan-out of more than one branch. {@link tame} keeps the
 * first branch in both. And a question beside a branch whose first step cannot be stored: that write fails the whole
 * fan-out, so the question is not asked ({@link stored}).
 */
import * as fc from 'fast-check';
import { expect, it } from 'vitest';

import type { FlowChart, StageNode } from '../../../src/index.js';
import { flowChart, FlowChartExecutor, interrupt, refuseAnswer } from '../../../src/index.js';
import { resumePropertyParameters } from './resume-property-config.js';
import type { ResumeMode } from './resume-real-chart-fixture.js';

type S = Record<string, any>;
interface Step {
  /** `batch`: a per-item step, each branch the chart of one item. */
  kind: 'stage' | 'mount' | 'fork' | 'selector' | 'decider' | 'batch';
  /** How many questions its function asks with `interrupt()`. */
  asks: number;
  /** A mount whose chart is loaded when a run reaches it: at once, or by a promise. */
  lazy: false | 'now' | 'later';
  /** Then it returns one more, which its `resume` handler answers. */
  gate: boolean;
  /** `$break`: in place of that question, or at its end. */
  breaks: false | 'early' | 'late';
  /** After its answers and its write: it throws, or it writes a value that cannot be stored. */
  fails: false | 'throws' | 'spoils';
  failFast: boolean;
  /** Of a batch: it runs one item at a time. */
  inTurn: boolean;
  /** Of a batch: it keeps the error of an item that fails it (`catchError`). */
  keeps: boolean;
  /** It calls `$break` and asks one more question all the same. */
  both?: true;
  branches: Step[][];
}
interface Plan {
  steps: Step[];
  passes: number;
  mounted: boolean;
  /** Which questions get an answer first that their step refuses, counted over the run. */
  refused: boolean[];
  /** And how: by the call alone, after a write that cannot be stored, or it catches its own refusal and goes on. */
  refuses: 'plainly' | 'spoilt' | 'caught';
}

const { steps } = fc.letrec<{ steps: Step[]; step: Step; plain: Step; dispatcher: Step }>((tie) => ({
  steps: fc.array(tie('step'), { minLength: 1, maxLength: 3 }),
  step: fc.oneof({ maxDepth: 3, depthSize: 'small' }, tie('plain'), tie('dispatcher'), tie('dispatcher')),
  plain: fc.record({
    kind: fc.constantFrom('stage' as const, 'stage' as const, 'mount' as const),
    lazy: fc.constantFrom(false as const, 'now' as const, 'later' as const),
    asks: fc.constantFrom(0, 1, 1, 2),
    gate: fc.constantFrom(false, false, true),
    breaks: fc.constantFrom(false as const, false as const, false as const, 'early' as const, 'late' as const),
    fails: fc.constantFrom(
      false as const,
      false as const,
      false as const,
      false as const,
      'throws' as const,
      'spoils' as const,
    ),
    failFast: fc.constant(false),
    inTurn: fc.constant(false),
    keeps: fc.constant(false),
    branches: fc.constant([]),
  }),
  dispatcher: fc.record({
    kind: fc.constantFrom('fork' as const, 'selector' as const, 'decider' as const, 'batch' as const),
    lazy: fc.constant(false as const),
    asks: fc.constant(0),
    gate: fc.constant(false),
    breaks: fc.constant(false as const),
    fails: fc.constant(false as const),
    failFast: fc.constantFrom(false, false, true),
    inTurn: fc.boolean(),
    keeps: fc.boolean(),
    branches: fc.array(tie('steps'), { minLength: 1, maxLength: 3 }),
  }),
}));
const plans: fc.Arbitrary<Plan> = fc.record({
  steps: steps.map((all) => all.map(tame)),
  passes: fc.integer({ min: 1, max: 2 }),
  mounted: fc.boolean(),
  refused: fc.array(fc.boolean(), { maxLength: 6 }),
  refuses: fc.constantFrom('plainly' as const, 'spoilt' as const, 'caught' as const),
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

/** A chain whose first step, if it fails, throws. */
const stored = ([first, ...rest]: Step[]): Step[] => [{ ...first, fails: first.fails && 'throws' }, ...rest];

function tame({ fails, ...rest }: Step): Step {
  // What a step wrote before it returned its question is stored when it asks. On a run that never pauses it is lost with
  // the write that cannot be stored.
  const step = { ...rest, fails: rest.gate && fails === 'spoils' ? ('throws' as const) : fails };
  const all = step.branches.slice(0, step.failFast ? 1 : undefined).map((chain) => chain.map(tame));
  const branches = all.map((chain, i) => (all.some((other, n) => n !== i && asking(other)) ? stored(chain) : chain));
  if (step.kind === 'decider' || step.kind === 'batch' || !branches.some(asksDeeper)) return { ...step, branches };
  const first = branches.findIndex(asking);
  return { ...step, branches: branches.map((chain, i) => (i === first ? chain : chain.map(silent))) };
}

/** The logger is told of every branch that fails, and would fill the test output. */
const quiet = () => undefined;
const logger = { info: quiet, log: quiet, debug: quiet, error: quiet, warn: quiet };

const answerTo = (reason: string) => `yes, ${reason}`;
const NOT_THIS = 'an answer to something else';
const spoil = (s: S) => {
  s.spoilt = () => undefined;
};

/** One level by hand: the builder never nests a fork in a branch of the same graph, a caller can. */
function build(plan: Plan, answersAtOnce: boolean, ran: string[] = []): FlowChart {
  type Subflows = Record<string, { root: StageNode }>;
  const subflows: Subflows = {};
  const checked = (s: S, answer: string, reason: string): string => {
    if (answer !== NOT_THIS) return answer;
    if (plan.refuses === 'spoilt') spoil(s);
    try {
      return refuseAnswer(s, new TypeError(`${reason}: ${answer}`));
    } catch (error) {
      if (plan.refuses === 'caught') return answer;
      throw error;
    }
  };
  const answers = (s: S, id: string, asks: number) =>
    Array.from({ length: asks }, (_, n) => {
      const reason = `${id} question ${n}`;
      return answersAtOnce ? answerTo(reason) : checked(s, interrupt<string>(s as never, { reason }), reason);
    });

  /** `first`, then the step's own question when it has one, then `last` with its answer. */
  const asksAfter = (step: Step, id: string, first: (s: S) => unknown, last: (s: S, answer?: string) => void) => {
    const reason = `${id} gate`;
    const endsEarly = step.kind === 'stage' && step.breaks === 'early';
    if (step.gate && !answersAtOnce) {
      const fn = (s: S) => {
        first(s);
        return endsEarly && !step.both ? undefined : { reason };
      };
      return { fn, isPausable: true, resumeFn: (s: S, answer: string) => last(s, checked(s, answer, reason)) };
    }
    return {
      fn: (s: S) => {
        const gave = first(s);
        if (step.both) interrupt(s as never, { reason });
        if (step.gate && endsEarly) return undefined;
        last(s, step.gate ? answerTo(reason) : undefined);
        return gave;
      },
    };
  };

  const chain = (
    all: Step[],
    at: string,
    before: string[],
    end?: StageNode,
    own: Subflows = subflows,
  ): StageNode | undefined => {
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
          ran.push(id);
          if (step.both) s.$break(id);
        },
        (s, answer) => {
          s.gate = answer;
          if (step.fails === 'throws') throw new RangeError(`${id} broke`);
          if (step.fails === 'spoils') spoil(s);
        },
      );
      if (step.lazy) {
        const loaded = { root: { id: 'in', name: 'In', ...inner } as unknown as StageNode, stageMap: new Map() };
        node.subflowResolver = () => (step.lazy === 'now' ? loaded : Promise.resolve(loaded));
      } else own[id] = { root: { id: `${id}/in`, name: 'In', ...inner } as unknown as StageNode };
      Object.assign(node, {
        isSubflowRoot: true,
        subflowId: id,
        subflowName: id,
        subflowMountOptions: { outputMapper: (out: S) => ({ [id]: { answers: out.answers, gate: out.gate } }) },
      });
    } else if (step.kind === 'batch') {
      node.isDynamicParallel = true;
      node.parallelForEach = {
        // What it writes is a part of the step: it lands once, whoever asks.
        items: (s: S) => {
          s[`${id} picks`] = (s[`${id} picks`] ?? 0) + 1;
          return step.branches.map((_, index) => ({ index }));
        },
        // The chart is made from the item, so an item that comes back changed makes another chart.
        branch: (item: { index: number }) => {
          const nested: Subflows = {};
          const next = chain(step.branches[item.index], `${id}-${item.index}-`, [], undefined, nested);
          return { root: { id: 'in', name: 'In', fn: () => undefined, next }, stageMap: new Map(), subflows: nested };
        },
        into: id,
        maxBranches: 10,
        ...(step.failFast && { failFast: true }),
        ...(step.inTurn && { concurrency: 1 }),
      };
      if (step.keeps) node.catchError = { into: `${id} kept` };
    } else {
      const branchIds = step.branches.map((branch, i) => `${id}-${i}-${branch.length}`);
      const first = (s: S) => {
        const given = answers(s, id, step.asks);
        s[id] = { pass: s.pass, saw: saw(s), given };
        ran.push(id);
        if (step.breaks === 'early' || step.both) s.$break(id);
        if (step.kind === 'decider') return branchIds[0];
        return step.kind === 'selector' ? branchIds : undefined;
      };
      const last = (s: S, answer?: string) => {
        if (step.gate) s[id] = { ...s[id], gate: answer };
        if (step.fails === 'throws') throw new RangeError(`${id} broke`);
        if (step.fails === 'spoils') spoil(s);
        if (step.breaks === 'late') s.$break(id);
      };
      Object.assign(node, asksAfter(step, id, first, last));
      if (step.kind === 'decider') node.deciderFn = true;
      else if (step.failFast) node.failFast = true;
      if (step.kind === 'selector') node.selectorFn = true;
      if (step.branches.length > 0) {
        node.children = step.branches.map((branch, i) => ({
          ...chain(branch, `${id}-${i}-`, [id], undefined, own),
          ...(step.kind !== 'fork' && { branchId: branchIds[i] }),
        }));
      }
    }
    node.next = chain(rest, at, rows, end, own);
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
  const chart = { root, stageMap: new Map(), subflows, scopeFactory, logger } as unknown as FlowChart;
  if (!plan.mounted) return chart;
  return flowChart('Top', () => undefined, 'top')
    .setLogger(logger)
    .addSubFlowChartNext('sf', chart, 'Sf', { outputMapper: (out: S) => ({ out }) })
    .build();
}

async function finish(plan: Plan, mode: ResumeMode, answersAtOnce: boolean, ran?: string[]) {
  const breaks: string[] = [];
  const open = () => {
    const executor = new FlowChartExecutor(build(plan, answersAtOnce, ran));
    executor.attachFlowRecorder({
      id: 'breaks',
      onBreak: (event) => {
        breaks.push(event.stageName);
      },
    });
    return executor;
  };
  let executor = open();
  let result: any = await settle(executor.run());
  let pauses = 0;
  let refusals = 0;
  for (; result?.paused === true; pauses++) {
    if (pauses > 200) throw new Error('the run never ends');
    const checkpoint = executor.getCheckpoint()!;
    const { reason } = checkpoint.pauseData as { reason: string };
    const answerWith = (answer: string) => {
      if (mode === 'cross') executor = open();
      return settle(executor.resume(mode === 'cross' ? JSON.parse(JSON.stringify(checkpoint)) : checkpoint, answer));
    };
    if (plan.refused[pauses]) {
      // Whatever is around the step: `resume()` rejects with its error, and the same stop can be answered again.
      expect(shape(await answerWith(NOT_THIS), mode)).toEqual({ rejectedWith: `TypeError: ${reason}: ${NOT_THIS}` });
      refusals++;
    }
    result = await answerWith(answerTo(reason));
  }
  const failedAt = executor.getFailureContext()?.stage?.runtimeStageId.split('#')[0];
  const state = shape(executor.getSnapshot().sharedState, mode);
  const gave = { result: shape(result, mode), failedAt, breaks: breaks.sort(), state };
  return { pauses, refusals, gave: mode === 'cross' ? asStored(gave) : gave };
}

const settle = (run: Promise<unknown>) => run.catch((error: Error) => ({ rejectedWith: error }));

/**
 * What JSON keeps of a value: in a list `undefined` (a failed item) turns into `null`, and an `Error` is `{}`. (One that
 * was stored has its `code` as a field of its own, where the platform's own error has it from its class.)
 */
const asStored = (value: unknown) =>
  JSON.parse(JSON.stringify(value, (_key, inner) => (inner instanceof Error ? {} : inner)));

/**
 * An `Error` by its name and message: a stored checkpoint does not keep its identity. Nor the name of the platform's
 * own error for a value that cannot be stored, once it is written to state. The results of a batch are data of the app,
 * like the state: through JSON an `Error` in them is `{}`.
 */
function shape(value: any, mode: ResumeMode): any {
  if (value instanceof Error) return `${value.name.replace('DataCloneError', 'Error')}: ${value.message}`;
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value) && mode === 'cross') return asStored(value);
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, shape(inner, mode)]));
}

/** The plan with one of its steps, `pick`, made to call `$break` and ask, and the id it gets. Nothing else fails. */
function withBoth(plan: Plan, pick: number): { plan: Plan; id: string } {
  const ids: string[] = [];
  const mark = (chain: Step[], at: string, target?: string): Step[] =>
    chain.map((step, i) => {
      const id = `${at}${chain.length - i}`;
      ids.push(id);
      const branches = step.branches.map((branch, n) => mark(branch, `${id}-${n}-`, target));
      return { ...step, fails: false as const, branches, ...(id === target && { both: true as const }) };
    });
  mark(plan.steps, 's');
  const id = ids[pick % ids.length];
  return { plan: { ...plan, refused: [], steps: mark(plan.steps, 's', id) }, id };
}

/** Is `other` in a branch of `id`, or a later step of the chain `id` is in or of a chain around it, or inside such a step? */
function comesAfter(id: string, other: string): boolean {
  if (other.startsWith(`${id}-`)) return true;
  const [mine, theirs] = [id, other].map((text) => text.slice(1).split('-').map(Number));
  // An id is step, branch, step, …: the steps count down along their chain.
  const differs = mine.findIndex((n, level) => n !== theirs[level]);
  return differs % 2 === 0 && theirs[differs] < mine[differs];
}

for (const mode of ['same', 'cross'] as const) {
  // The seed is in the name, so a failure can be run again (RESUME_PROPERTY_SEED).
  const parameters = resumePropertyParameters(process.env);
  it(`a run that paused inside its branches ends as the run that never paused: ${mode}-executor (seed ${parameters.seed})`, async () => {
    let paused = 0;
    let refused = 0;
    await fc.assert(
      fc.asyncProperty(plans, async (plan) => {
        const straight = await finish(plan, mode, true);
        const resumed = await finish(plan, mode, false);
        paused += resumed.pauses;
        refused += resumed.refusals;
        expect(straight.pauses).toBe(0);
        expect(resumed.gave).toEqual(straight.gave);
      }),
      parameters,
    );
    if (parameters.numRuns > 1) {
      expect(paused, 'the charts really pause').toBeGreaterThan(100);
      expect(refused, 'and really refuse').toBeGreaterThan(50);
    }
  }, 60_000);

  it(`a step that calls $break and asks stops the run, and no step after it runs: ${mode}-executor (seed ${parameters.seed})`, async () => {
    let reached = 0;
    await fc.assert(
      fc.asyncProperty(plans, fc.nat(), async (plan, pick) => {
        const { id, plan: withStep } = withBoth(plan, pick);
        const ran: string[] = [];
        const { result } = (await finish(withStep, mode, false, ran)).gave;
        const at = ran.lastIndexOf(id);
        expect(result?.rejectedWith ?? 'finished').toMatch(
          at < 0 ? /^finished$/ : / called \$break and then asked a question\./,
        );
        if (at < 0) return;
        reached += 1;
        expect(ran.slice(at).filter((other) => comesAfter(id, other))).toEqual([]);
      }),
      parameters,
    );
    if (parameters.numRuns > 1) expect(reached, 'the runs really get there').toBeGreaterThan(40);
  }, 60_000);
}
