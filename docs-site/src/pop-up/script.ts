/**
 * The film at the top of the home page. It has no time of its own: it goes on as far as a reader scrolls, so every moment
 * is a number. 0 is the top of the page, and each whole number is about one part of the story.
 */
import { wrote, type Runs } from './runs.ts';

export interface Words { readonly title: string; readonly text: string; readonly tag?: 'drawn' | 'run' }

/** What is said in each part. The first one is the heading of the page. The values come from two recorded runs. */
export const words = ({ before, after }: Runs): readonly Words[] => {
  const [total, tier, day, soon] = [wrote(before, 0), wrote(before, 1), wrote(before, 5), wrote(after, 5)];
  return [
    { title: 'Your algorithm is the app.', text: 'Draw the steps and the rules as a flowchart. With footprintjs, that drawing is what runs.' },
    { title: 'It starts as a drawing.', text: 'A few steps, and a rule that picks the way. Everybody can follow it.' },
    { title: 'Then AI turns it into code.', text: 'Fast, and spread over many files. The drawing is gone.', tag: 'drawn' },
    { title: 'And a customer asks why.', text: `The order comes ${day}, not ${soon}. Now AI has to find the steps again.`, tag: 'drawn' },
    { title: 'What if the drawing stayed?', text: 'It stands up. With footprintjs, each box is a step in the code, under its own name.' },
    { title: 'AI writes the code, box by box.', text: 'One small function for each box. The way through them stays yours.', tag: 'drawn' },
    { title: 'An order walks in.', text: 'On its back: the code that runs now, and what each box wrote.', tag: 'run' },
    { title: 'A rule picks the way.', text: `Express is for premium. This order is ${tier}.`, tag: 'run' },
    { title: 'The same question comes.', text: `It arrives ${day}. Why not ${soon}?`, tag: 'run' },
    { title: 'Now the run can answer.', text: 'Follow its footprints back, from the answer to the cause.', tag: 'run' },
    { title: 'There it is.', text: `The rule says more than 100. This order is exactly ${total}.`, tag: 'run' },
    { title: 'Change one box.', text: `The next order of ${wrote(after, 0)} goes express and arrives ${soon}. No other step was touched.`, tag: 'run' },
    { title: 'Every run leaves a footprint.', text: '' },
  ];
};

/** When things happen. */
export const T = {
  folds: 0.5, flat: 1.05,
  tears: 1.78, torn: 2.5, asks: 2.95, digs: 3.0, back: 3.72, whole: 4.08,
  pops: 4.1, stands: 4.85, fills: 5.04, filled: 6.54,
  walks: 6.82, add: 7.26, tier: 7.9, note: 8.32, pick: 8.8, way: 9.4, day: 9.84, there: 9.98, asked: 10.04,
  trace: 10.74, traced: 12.54,
  opens: 12.84, fix: 13.69, fixed: 13.84, again: 13.9, glad: 14.64,
  shuts: 14.88, logo: 15.04, end: 15.64,
} as const;

/** When the words of each part are there. */
export const SAYS: readonly (readonly [from: number, until: number])[] = [
  [-1, 0.42], [0.66, 1.62], [1.8, 2.72], [2.88, 3.62], [T.back + 0.14, 4.86], [T.fills - 0.04, T.filled + 0.1], [T.walks + 0.02, T.note + 0.04], [T.pick - 0.28, T.way + 0.26],
  [T.there - 0.12, T.trace - 0.16], [T.trace - 0.02, T.traced + 0.14], [T.opens - 0.02, T.fix - 0.11], [T.fix - 0.01, T.glad + 0.14], [T.logo, 30],
];
/** Which part of the story a moment belongs to, and whether its words are there. Between the words of two parts it is still the first of the two. */
export function partOf(t: number): { readonly no: number; readonly says: boolean } {
  const no = SAYS.findLastIndex(([from]) => t >= from);
  return { no, says: t < SAYS[no]![1] };
}
/** Where the page goes to when somebody chooses a part. */
export const STOPS: readonly number[] = [0, 1.3, 2.45, 3.3, 4.7, 5.52, T.tier, T.pick + 0.15, T.asked + 0.18, 12.2, T.opens + 0.45, T.glad, T.end - 0.02];