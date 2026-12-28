/**
 * The reader's thumb is the motor of the tape. It works like the winder of a camera: one event after the other comes
 * under the head and rests there, so a page that stands still shows a whole moment and not something in between.
 * Pure numbers, so a test can ask for any place.
 */
import { ease, lerp, win } from '../film/math.ts';

/** How far the page goes for the walk to the next step, when it goes 1 for the next event. */
const WALK = 1.9;
/** From when until when the tape moves, of the way from one event to the next. */
const [GOES, STOPS] = [0.14, 0.88];

/** A part of the page in which the tape moves: from which event on, and from where to where. */
export interface Stretch { readonly first: number; readonly from: number; readonly to: number }
/** A place on the page, and the moment of the run that is shown there. */
export type Notch = readonly [place: number, moment: number];

/** The run as the page has to know it. */
export interface Run {
  /** For each event: the moment at which all it causes can be seen, in seconds. */
  readonly rests: readonly number[];
  /** Which events come after a walk to the next step. */
  readonly walks: readonly number[];
  /** When everything is ready to go, and when it is over and nothing blinks any more. */
  readonly start: number;
  readonly end: number;
}

/** Where on the page each event has its place. The run begins at 0 and is over at `long`. */
export function notches({ rests, walks, start, end }: Run, stretches: readonly Stretch[], long: number): Notch[] {
  const places = stretches.flatMap(({ first, from, to }, n) => {
    let way = 0;
    const ways = rests.slice(first, stretches[n + 1]?.first).map((_, i) => (way += i ? (walks.includes(first + i) ? WALK : 1) : 0));
    return ways.map((one) => lerp(from, to, way ? one / way : 0));
  });
  return [[0, start], ...places.map((place, i) => [place, rests[i]!] as const), [long, end]];
}

/** The moment of the run that belongs to a place on the page. */
export function momentAt(all: readonly Notch[], place: number): number {
  const n = all.findIndex(([at]) => at > place);
  if (n === 0) return all[0]![1];
  if (n < 0) return all.at(-1)![1];
  const [[from, a], [to, b]] = [all[n - 1]!, all[n]!];
  return lerp(a, b, ease.inOut(win(GOES, STOPS, win(from, to, place))));
}
