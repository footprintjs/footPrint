/** The film of the home page: its clock in seconds and its words. The values come from two recorded runs. */
import type { Run } from '../order/record.ts';

/** The same order, before and after one step was fixed. */
export interface Runs { readonly before: Run; readonly after: Run }

export const T = {
  say: 0.7, nod: 1.8, draw: 2.5, // the idea
  read: 6.9, forget: 11.9, // build, the usual way
  fill: 15.5, drop: 17, reset: 19.5, more: 20.5, built: 23, // build, flow first
  walk: 24, stood: 29.6, ask: 29.9, // live
  dig: 32.1, snap: 38.3, // the usual way to find out
  call: 38.9, trace: 41, found: 43.2, // one call
  words: 45.3, open: 45.9, tell: 46.5, fix: 50, shut: 50.9, // the finding, and the fix
  rerun: 51.4, redone: 54.4,
  piles: 56.6, rise: 61.6, stars: 64.8, end: 68.6,
} as const;

export interface Beat {
  readonly id: string;
  readonly name: string;
  readonly from: number;
  readonly to: number;
  /** Which of the two jobs it is about, and which way of doing it. */
  readonly k?: string;
  readonly h: string;
  readonly s: string;
  /** The moment to show when less motion is asked for. */
  readonly still?: number;
}

const wrote = (run: Run, step: number) => run.steps[step]!.writes[0]![1];

export function beats({ before, after }: Runs): readonly Beat[] {
  return [
    { id: 'start', name: 'Flow first', from: 0, to: 6.3, h: 'Flow first.', s: 'A new code pattern for the AI era. You own the flow, AI writes the steps, and every run leaves a trail.', still: 5.6 },
    { id: 'usual', name: 'Build: usual', from: T.read, to: 15.1, k: 'Build, the usual way', h: 'AI reads, and reads.', s: 'File after file, to work out the flow. The next session starts from zero. Everything it reads costs tokens.', still: T.forget - 0.3 },
    { id: 'first', name: 'Build: flow first', from: T.fill, to: 23.2, k: 'Build, flow first', h: 'The flow is already there.', s: 'The flowchart is the real code. AI fills in one small step at a time. A new session reads the flow and carries on.', still: 21.6 },
    { id: 'live', name: 'Live', from: 23.5, to: 31.7, k: 'Live', h: 'Your app leaves footprints.', s: 'The same flowchart runs. What each step read and wrote stays behind, and each fork says which rule it followed.', still: 31.2 },
    { id: 'usual', name: 'Find out: usual', from: T.dig, to: 38.5, k: 'Live, the usual way', h: `Why ${wrote(before, 5).replace('in ', '')}? AI digs.`, s: 'Log lines, then the files again, to work out what happened. All of it costs tokens.', still: 37.6 },
    { id: 'first', name: 'Find out: flow first', from: T.call, to: 45, k: 'Live, flow first', h: 'One call. The path comes back.', s: `From the answer to its cause: ${wrote(before, 5)}, because ${wrote(before, 4)}, because no rule matched, because the total was ${wrote(before, 0)}.`, still: 44.4 },
    { id: 'first', name: 'In plain words', from: T.words, to: 49.8, k: 'Live, flow first', h: 'AI puts it into words.', s: 'To do that, it opens one step of the path, not the whole app.', still: 48.6 },
    { id: 'first', name: 'The fix', from: T.fix, to: 56.2, k: 'Live, flow first', h: 'One box changes.', s: `The next order of ${wrote(after, 0)} arrives ${wrote(after, 5)}. No other step was touched.`, still: 55.6 },
    { id: 'piles', name: 'What AI read', from: 56.5, to: 61.4, h: 'What AI had to read.', s: 'The usual way: files, the files again, log lines, more files. Flow first: the flow, one path, one step. This is an example, not a measurement.', still: 60.6 },
    { id: 'rest', name: 'Own the flow', from: 62.4, to: Infinity, h: 'Vibe code the steps. Own the flow.', s: '', still: T.end },
  ];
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
