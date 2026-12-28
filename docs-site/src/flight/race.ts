/**
 * The race of the three recorders once more, as a flight. The plane goes on while the step works or waits for the bank.
 * It hangs still while the step has to write a note itself. Pure numbers, from the same run as the strip below it.
 */
import type { Race } from '../recorders/race.ts';
import type { Moving, Sheet } from '../motion/frames.ts';
import { Track } from '../motion/track.ts';

/** From where to where the plane flies, in a picture that is 400 wide. */
export const [FROM, TO] = [46, 326];

type Time = readonly [from: number, to: number];

/** When something of the run goes on. Times that touch each other or lie over each other become one. */
export function goesOn({ spans, done }: Pick<Race, 'spans' | 'done'>): Time[] {
  const joined: [number, number][] = [];
  for (const { from, to } of spans.filter(({ what }) => what !== 'note').sort((a, b) => a.from - b.from)) {
    const last = joined.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], Math.min(to, done));
    else joined.push([from, Math.min(to, done)]);
  }
  return joined;
}

/** The way of the plane, and the places where it stood still: the same way for each run, so one sees who comes first. */
export function flies(run: Pick<Race, 'spans' | 'done'>, when: (ms: number) => number, long: number): { readonly way: Track; readonly stops: readonly { readonly x: number; readonly at: number }[] } {
  const goes = goesOn(run);
  const all = goes.reduce((sum, [from, to]) => sum + to - from, 0);
  const way = new Track({ x: FROM });
  let gone = 0;
  const stops = goes.flatMap(([from, to], i) => {
    gone += to - from;
    const x = FROM + (gone / all) * (TO - FROM);
    way.to(when(from), when(to) - when(from), { x }, 'even');
    return to < (goes[i + 1]?.[0] ?? run.done) ? [{ x, at: when(to) }] : [];
  });
  way.to(long - 0.3, 0.3, { o: 0 });
  return { way, stops };
}

/** What moves in the sky over a picture. It moves with the picture, so it is on the same sheet. `still` is the moment that the page shows before. */
export interface Air { readonly plane: Moving; readonly goal: Moving; readonly stops: readonly { readonly x: number; readonly moves: Moving }[] }
export function air(run: Race, sheet: Sheet, when: (ms: number) => number, still: number): Air {
  const long = sheet.picture.seconds;
  const { way, stops } = flies(run, when, long);
  /** It comes with a small jump and stays. */
  const comes = (at: number) => sheet.add(new Track({ o: 0, s: 0.4 }).to(at, 0.25, { o: 1, s: 1 }, 'back').to(long - 0.3, 0.3, { o: 0 }), still);
  return { plane: sheet.add(way, still), goal: comes(when(run.done)), stops: stops.map(({ x, at }) => ({ x, moves: comes(at) })) };
}
