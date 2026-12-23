/**
 * The story of the How it works page. The words are filled in from a recorded run, and `agrees` stops the build when
 * a run no longer does what the film shows.
 */
import { win } from '../film/math.ts';
import type { Run, Step } from '../order/record.ts';
import { FAMILY } from '../site.ts';

export interface Beat {
  readonly id: string;
  /** The name on the line of stops. */
  readonly name: string;
  readonly h: string;
  readonly s: string;
  /** The same thing in code, or what the library answered. */
  readonly code?: string;
}

const STOPS = ['start', 'chart', 'run', 'write', 'keep', 'read', 'listen', 'fork', 'end', 'why', 'left', 'back', 'built'] as const;
export type Stop = (typeof STOPS)[number];
export const LAST = STOPS.length - 1;
/** The number of each stop. Everything in the film is timed from these. */
export const AT = Object.fromEntries(STOPS.map((stop, i) => [stop, i])) as Record<Stop, number>;

const step = (run: Run, stage: string): Step => {
  const found = run.steps.find((one) => one.stage === stage);
  if (!found) throw new Error(`How it works: the run has no step "${stage}".`);
  return found;
};
const wrote = (one: Step) => one.writes[0]![1];

export function beats(run: Run): readonly Beat[] {
  const [add, tier, day] = [step(run, 'add'), step(run, 'tier'), step(run, 'day')];
  const [total, level, arrives] = [wrote(add), wrote(tier), wrote(day)];
  const { took, rule } = run.fork;
  const say: Record<Stop, Omit<Beat, 'id'>> = {
    start: { name: 'Start', h: 'How a run explains itself.', s: 'One step at a time.' },
    chart: { name: 'The chart', h: 'You draw the work as a chart.', s: 'Each box is one step: a small function of yours. Nothing has run yet.', code: "flowChart('Add up', …).addFunction('Set tier', …)" },
    run: { name: 'A run', h: 'Then a run walks it.', s: `Two prices go in, ${run.prices.join(' and ')}. Every box it steps on gets its own number.`, code: `run({ input: { prices: [${run.prices.join(', ')}] } })` },
    write: { name: 'A write', h: 'What a step writes waits first.', s: `The step adds them up: ${total}. The value is held in a tray while the step is still working.`, code: 'scope.total = …' },
    keep: { name: 'The record', h: 'The step ends, and it is kept.', s: 'The tray is emptied into the state, and the record gets one entry: which step, and what it changed. A step that fails leaves its entry too.', code: `commitLog[0]  ${add.id}  total = ${total}` },
    read: { name: 'A read', h: 'What it read is kept too.', s: `The next step reads the total and writes ${level}. Now the two steps are joined, and nobody had to log a thing.`, code: `${tier.id}  read total  wrote tier` },
    listen: { name: 'Listeners', h: 'Someone was listening.', s: 'Plug in a listener before the run, and it hears each step. This one writes plain sentences, without AI. If it breaks, the run goes on.', code: 'chart.recorder(narrative())' },
    fork: { name: 'A fork', h: 'A fork says why it turned.', s: `Is the tier ${run.fork.value}? Yes, so the run takes ${took}. A second listener keeps the rule that matched and the value it saw.`, code: `controlDepRecorder()  "${rule}"  ✓  ${took}` },
    end: { name: 'The result', h: 'The run ends. Its trail stays.', s: `${run.steps.length} steps, ${run.steps.length} entries, one promise: it arrives ${arrives}.`, code: 'executor.getSnapshot()' },
    why: { name: 'Why?', h: `Now ask: why ${arrives}?`, s: `Walk back. ${cap(arrives)}, because ${took}. ${took}, because of the rule. The rule, because ${level}. ${cap(level)}, because ${total}.`, code: `causalChain(commitLog, '${day.id}', reads, { controlDeps })` },
    left: { name: 'What is left out', h: 'It knows what did not matter.', s: 'Nobody read the thank-you note, so it is not on the way. And at the first step the walk says where it has to stop: your input is outside the record.', code: `${run.gaps[0]?.id}  also used ${run.gaps[0]?.used}` },
    back: { name: 'Go back', h: 'Stand at any step again.', s: `The record can rebuild the state as it was. Here is step 2: there is a total and a tier, and no shipping yet.`, code: `time.jumpTo('${tier.id}'); time.stateAt()` },
    built: { name: 'Built on it', h: 'Others build on this trail.', s: 'Agents, apps, charts and a viewer. They all work with the same kind of record.' },
  };
  return STOPS.map((id) => ({ id, ...say[id] }));
}
const cap = (word: string) => word[0]!.toUpperCase() + word.slice(1);

/** What the film shows, beyond single values. If the library ever records something else, the page must change with it. */
export function agrees(run: Run): Run {
  const ids = run.steps.map(({ stage }) => stage).join();
  const path = run.why.map(({ from, to, key }) => `${from}<${to}:${key}`).join();
  const claims: readonly (readonly [string, boolean])[] = [
    ['the steps run in the order drawn', ids === 'add,tier,note,pick,express,day'],
    ['the fork matched its rule and took Express', run.fork.matched && run.fork.took === 'Express'],
    ['the fork wrote nothing and still has an entry', step(run, 'pick').writes.length === 0],
    ['the walk back is day, express, pick, tier, add', path === 'day#5<express#4:ship,express#4<pick#3:Premium order,pick#3<tier#1:tier,tier#1<add#0:total'],
    ['nobody read the note', run.steps.every(({ reads }) => reads.every(([key]) => key !== 'note'))],
    ['the walk back stops at the input, and says so', run.gaps.length === 1 && run.gaps[0]!.id === 'add#0' && run.gaps[0]!.used === 'args'],
    ['after step 2 the state holds a total and a tier', step(run, 'tier').state.map(([key]) => key).join() === 'total,tier'],
  ];
  const wrong = claims.filter(([, holds]) => !holds).map(([claim]) => claim);
  if (wrong.length) throw new Error(`How it works: the recorded run no longer shows that ${wrong.join('; ')}.`);
  return run;
}

/** Where the boxes stand on the table: x along it, z towards the reader. */
export const PLACE: Readonly<Record<string, readonly [x: number, z: number]>> = {
  add: [0, 0], tier: [4.2, 0], note: [8.4, 0], pick: [12.6, 0], express: [16.8, -1.55], standard: [16.8, 1.55], day: [21, 0],
};
export const JOINS: readonly (readonly [string, string])[] = [['add', 'tier'], ['tier', 'note'], ['note', 'pick'], ['pick', 'express'], ['pick', 'standard'], ['express', 'day'], ['standard', 'day']];
/** The state lies behind the chart, the record in front of it. Both are in line with the step that writes them. */
export const STATE_Z = -4.7;
export const LOG_Z = 5.5;
/** What the libraries are for that build on the record, by the names of ../site.ts. */
const FOR: Readonly<Record<string, string>> = { agentfootprint: 'agents', 'HACI Footprint': 'apps', VizFootprint: 'charts', 'Flow Lens': 'the viewer' };
export const OTHERS = FAMILY.flatMap(([name]) => (FOR[name] ? [[name, FOR[name]] as const] : []));

/** When each step is walked on, ends, and is kept, in stops. */
export interface Times { readonly on: number; readonly writes: number; readonly keeps: number }
export const TIMES: Readonly<Record<string, Times>> = {
  add: { on: 1.86, writes: 2.62, keeps: 3.55 },
  tier: { on: 4.42, writes: 4.62, keeps: 4.8 },
  note: { on: 5.45, writes: 5.52, keeps: 5.66 },
  pick: { on: 6.3, writes: 6.6, keeps: 6.7 },
  express: { on: 6.9, writes: 7.1, keeps: 7.26 },
  day: { on: 7.56, writes: 7.66, keeps: 7.78 },
};
/** How far the film stands at step 2 again: what came later goes quiet, until the last stop. */
export const standing = (at: number) => win(AT.back - 0.45, AT.back - 0.12, at) * (1 - win(AT.built - 0.7, AT.built - 0.4, at));

/** Where the camera looks: when, x, z, how much of the table is seen, and how far it has turned. On a phone it follows what moves. */
const WIDE = [
  [0, 9.4, 0.9, 34, -0.34], [1, 8.8, -1.3, 30, -0.12], [2, -1.8, -0.4, 18, -0.14], [3, -1.7, 0.1, 15, -0.12], [4, -2, 0.5, 20.5, -0.1], [5, -1, 0.4, 22, -0.07], [6, 7.2, -2.9, 29.5, -0.04],
  [7, 11, -2.2, 27, -0.05], [8, 9.4, -2.6, 34, -0.07], [9, 9.4, 1, 31, 0.04], [10, 5.2, 0.7, 25, 0.05], [11, 9, -2.7, 32.5, -0.03], [12, 9.6, -0.1, 41, -0.14],
];
const NARROW = [
  [0, 8.6, 1, 24, -0.3], [0.7, 4, 0, 14.5, -0.1], [1.05, 4, 0, 14.5, -0.1], [1.4, 17, 0, 14.5, -0.08], [1.75, -0.4, 0, 9, -0.12], [2, -0.4, 0, 9, -0.12], [3, 0.2, 0.8, 7.6, -0.1], [3.4, 0.2, 0.8, 7.6, -0.1], [3.8, 0.2, 1.4, 11, -0.08], [4, 0.2, 1.4, 11, -0.08], [5, 2.4, 1.2, 11.5, -0.06], [6, 8.2, -3.2, 12.5, -0.04],
  [6.6, 13, 0, 10, -0.06], [7, 14.4, 0.2, 11.5, -0.06], [7.8, 20.6, 1.6, 9.5, -0.06], [8, 20.6, 1.6, 9.5, -0.06], [8.35, 19, 4, 11, 0.03], [8.9, 3, 4, 11, 0.03], [9, 10.5, 3.6, 26, 0.03], [10, 4.4, 4.4, 13, 0.04], [11, 6.4, 0.6, 17, -0.03], [12, 9.8, 5.2, 27, -0.12],
];
export const cameraKeys = (narrow: boolean) => (narrow ? NARROW : WIDE);
