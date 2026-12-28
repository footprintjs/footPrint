/** The two recorded runs that the film tells of: the same order, before and after one step was fixed. */
import type { Run } from '../order/record.ts';

export interface Runs { readonly before: Run; readonly after: Run }
/** What the step with this number wrote. */
export const wrote = (run: Run, step: number): string => run.steps[step]!.writes[0]![1];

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
