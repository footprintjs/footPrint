/**
 * The story of the home page and of How it works: an order of exactly 100 that arrives late, and the one step that was
 * wrong. Every value comes from two recorded runs. `story` stops the build when the words or the pictures say something else.
 */
import { frames, shows, type Label } from '../model/places.ts';
import { ask } from './ask.ts';
import { fixed } from './fixed.ts';
import { record, type Run, type Step } from './record.ts';

export const PRICES = [60, 40];
/** Where the name of each step stands in the picture. */
const SIDE = { add: 'right', tier: 'right', note: 'right', pick: 'under', express: 'above', standard: 'right', day: 'below' } as const;
/** The way to Express goes left from the fork and then down. Its name stands above that corner. */
const CORNER = frames('order-draw')['pick']!.y - 1.4;
type Name = keyof typeof SIDE;
const NAMES = Object.keys(SIDE) as Name[];

export interface Story {
  readonly before: Run;
  readonly after: Run;
  /** What the library prints when it is asked why. */
  readonly answer: string;
  /** The names in each picture, and what stands beside them. */
  readonly labels: Readonly<Record<'draw' | 'fill' | 'run' | 'why' | 'fix' | 'back', readonly Label[]>>;
}

const at = (run: Run, stage: string): Step | undefined => run.steps.find((step) => step.stage === stage);
/** The value that a step wrote. */
export function wrote(run: Run, stage: Name): string {
  const step = at(run, stage);
  if (!step?.writes[0]) throw new Error(`The run has no value from the step "${stage}".`);
  return step.writes[0][1];
}

async function tell(): Promise<Story> {
  const [before, after, answer] = [await record(PRICES), await record(PRICES, fixed), await ask(PRICES)];
  const ids = ({ steps }: Run) => steps.map(({ stage }) => stage).join();
  const way = ({ why }: Run) => why.map(({ from, to }) => `${from}<${to}`).join();
  const claims: readonly (readonly [string, boolean])[] = [
    ['the steps run in the order drawn', ids(before) === 'add,tier,note,pick,standard,day' && ids(after) === 'add,tier,note,pick,express,day'],
    ['the order costs 100', wrote(before, 'add') === '100' && wrote(after, 'add') === '100'],
    ['no rule matched at first, and then one did', !before.fork.matched && after.fork.matched],
    ['the walk back is day, standard, pick, tier, add', way(before) === 'day#5<standard#4,standard#4<pick#3,pick#3<tier#1,tier#1<add#0'],
    ['the walk back stops at the input, and says so', before.gaps.length === 1 && before.gaps[0]!.id === 'add#0' && before.gaps[0]!.used === 'args'],
    ['it arrives in 5 days, and then tomorrow', wrote(before, 'day') === 'in 5 days' && wrote(after, 'day') === 'tomorrow'],
    ['nobody read the note', before.steps.every(({ reads }) => reads.every(([key]) => key !== 'note'))],
    ['the printed answer has the same steps, and not the note', ['Promise a day', 'Standard', 'Pick shipping', 'Set tier', 'Add up', '⚠'].every((name) => answer.includes(name)) && !answer.includes('Write note')],
    ['after step 1 the state holds a total and a tier', at(before, 'tier')!.state.map(([key]) => key).join() === 'total,tier'],
  ];
  const wrong = claims.filter(([, holds]) => !holds).map(([claim]) => claim);
  if (wrong.length) throw new Error(`The story of the order no longer agrees with its runs: ${wrong.join('; ')}.`);

  // the pictures: a footprint for each step that ran, and a light for each one that the picture is about
  const ran = (run: Run, lit: (step: Step) => boolean = () => true) => Object.fromEntries(run.steps.map((step) => [step.stage, [1, lit(step) ? 1 : 0] as const]));
  const back = new Set(before.why.flatMap(({ from, to }) => [from, to]));
  const early = before.steps.slice(0, 2);
  shows('order-draw', {});
  shows('order-fill', {});
  shows('order-run', ran(before));
  shows('order-why', ran(before, ({ id }) => back.has(id)));
  shows('order-fix', ran(after));
  shows('order-back', ran(before, (step) => early.includes(step)));

  // a way that one run did not take has its name from the other run
  const name = (stage: Name) => (at(before, stage) ?? at(after, stage)!).name;
  const labels = (says: (stage: Name) => Omit<Label, 'at' | 'side' | 'name'>): Label[] => NAMES.map((stage) => ({ at: stage, side: SIDE[stage], name: name(stage), ...(stage === 'express' && { y: CORNER }), ...says(stage) }));
  const values = (run: Run) => (stage: Name) => {
    const step = at(run, stage);
    if (!step) return { says: 'not taken', quiet: true };
    return { says: stage === 'pick' ? `took ${run.fork.took}` : step.writes.map(([key, value]) => `${key} = ${value}`).join() };
  };
  return {
    before, after, answer,
    labels: {
      draw: labels(() => ({})),
      fill: labels((stage) => ({ quiet: !['add', 'tier', 'note', 'pick'].includes(stage) })),
      run: labels(values(before)),
      why: labels((stage) => { const { says, quiet = false } = values(before)(stage); return { says, quiet: quiet || !back.has(at(before, stage)?.id ?? '') }; }),
      fix: labels(values(after)),
      back: labels((stage) => (early.some((step) => step.stage === stage) ? values(before)(stage) : { quiet: true })),
    },
  };
}

let once: Promise<Story> | undefined;
export const story = (): Promise<Story> => (once ??= tell());
