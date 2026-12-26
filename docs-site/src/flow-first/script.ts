/** The film of the home page: its clock in seconds and its words. The values come from two recorded runs. */
import type { Run } from '../order/record.ts';

/** The same order, before and after one step was fixed. */
export interface Runs { readonly before: Run; readonly after: Run }

export const T = {
  // the old way: it writes, it reads and reads again, and somebody asks why
  say: 0.6, nod: 1.7, write: 2.1, done: 5,
  read: 6.7, forget: 10.9,
  asks: 13.7, dig: 15.7, snap: 21.6,
  // the turn: the threads pull straight, the sheets line up, and the flow stands
  turn: 22, tidy: 22.9, draw: 23.9, first: 26,
  // flow first: it fills the boxes, the app runs, and the same person asks the same thing
  fill: 29.6, drop: 31.3, reset: 33.8, more: 34.8, built: 36.9,
  walk: 37.5, stood: 42.5, ask: 42.8,
  call: 45.2, trace: 47.3, found: 49.4,
  words: 51.5, open: 52.1, tell: 52.7, rule: 55.2, fix: 56.8, shut: 57.7,
  rerun: 58.2, redone: 61.2,
  piles: 63.4, rise: 68.4, stars: 71.6, end: 75.4,
} as const;

export interface Beat {
  readonly id: string;
  readonly name: string;
  readonly from: number;
  readonly to: number;
  /** Which way of working it shows, and which of the two jobs. */
  readonly k?: string;
  readonly h: string;
  readonly s: string;
  /** The moment to show when less motion is asked for. */
  readonly still: number;
}

const wrote = (run: Run, step: number) => run.steps[step]!.writes[0]![1];

export function beats({ before, after }: Runs): readonly Beat[] {
  return [
    { id: 'start', name: 'Vibe coding', from: 0, to: 6.3, h: 'Vibe coding is fast. Until you ask why.', s: 'With footprintjs, the flow comes first. AI fills in the steps, and you can ask a run why.', still: 5.8 },
    { id: 'old', name: 'It reads', from: T.read, to: 13.3, k: 'The old way: building', h: 'AI reads. And reads again.', s: 'To change anything, it works out the flow from file after file. A new session starts from zero. Everything it reads costs tokens.', still: T.forget - 0.3 },
    { id: 'old', name: 'Someone asks why', from: 13.6, to: 21.7, k: 'The old way: live', h: 'Then a customer asks why.', s: 'AI digs through log lines, then through the files again. The answer is in there, somewhere.', still: 20.9 },
    { id: 'turn', name: 'The turn', from: T.turn, to: 25.7, h: 'What if the flow came first?', s: '', still: 23.6 },
    { id: 'title', name: 'Flow first', from: T.first, to: 29.3, h: 'Flow first.', s: 'A new code pattern for the AI era. You own the flow, AI writes the steps, and every run leaves a trail.', still: 28.6 },
    { id: 'first', name: 'Build', from: T.fill, to: 37.1, k: 'The new way: building', h: 'AI fills in one box at a time.', s: 'The flowchart is the real code. A new session reads the flow and carries on.', still: 36.7 },
    { id: 'first', name: 'Live', from: 37.4, to: 44.8, k: 'The new way: live', h: 'Your app leaves footprints.', s: 'What each step read and wrote stays behind, and a recorder keeps the rule each fork followed. Then the same question comes.', still: 44.3 },
    { id: 'first', name: 'One call', from: T.call, to: 51.2, k: 'The new way: live', h: 'One call. The path comes back.', s: `From the answer to its cause: ${wrote(before, 5)}, because ${wrote(before, 4)}, because no rule matched, because the total was ${wrote(before, 0)}.`, still: 50.6 },
    { id: 'first', name: 'In plain words', from: T.words, to: 56.6, k: 'The new way: live', h: 'AI puts it into words.', s: 'To do that, it opens one step of the path, not the whole app.', still: 54.8 },
    { id: 'first', name: 'The fix', from: T.fix, to: 63, k: 'The new way: live', h: 'One box changes.', s: `The next order of ${wrote(after, 0)} arrives ${wrote(after, 5)}. No other step was touched.`, still: 62.4 },
    { id: 'piles', name: 'What AI read', from: 63.3, to: 68.2, h: 'What AI had to read.', s: 'The old way: files, the files again, log lines, more files. The new way: the flow, the flow again, one path, one step. This is an example, not a measurement.', still: 67.4 },
    { id: 'rest', name: 'Own the flow', from: 69.2, to: Infinity, h: 'Vibe code the steps. Own the flow.', s: '', still: T.end },
  ];
}

/** The words of a headline, sentence by sentence, each with its place in the headline. */
export function sentences(h: string): readonly (readonly { readonly word: string; readonly n: number }[])[] {
  let n = 0;
  return h.split(/(?<=[.?]) /).map((one) => one.split(' ').map((word) => ({ word, n: n++ })));
}

/** The film tells of an order of exactly 100 that was sent the slow way, and of one changed step. If the runs say otherwise, the build stops. */
export function agrees(runs: Runs): Runs {
  const { before, after } = runs;
  const path = ({ why }: Run) => why.map(({ from, to }) => `${from}<${to}`).join();
  const told =
    wrote(before, 0) === '100' && wrote(after, 0) === '100' &&
    path(before) === 'day#5<standard#4,standard#4<pick#3,pick#3<tier#1,tier#1<add#0' && !before.fork.matched &&
    after.fork.matched && after.steps[4]!.stage === 'express' && wrote(after, 5) !== wrote(before, 5);
  if (!told) throw new Error('The home page film no longer agrees with its recorded runs.');
  return runs;
}
