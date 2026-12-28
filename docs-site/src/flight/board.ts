/** The board of the translator: when the plane passes a step, when its slip falls, and when each line folds over. Pure numbers, from the run in `translate.ts`. */
import type { Moving, Sheet } from '../motion/frames.ts';
import { Track } from '../motion/track.ts';

/** One event, and what became of it for each tool. */
export interface Told { readonly step: string; readonly ms: number; readonly span: string; readonly line: string; readonly words: string }

/** The pictures are this much slower than the run: seconds for one ms. */
const SLOW = 0.052;
/** The moment of the picture for a moment of the run. */
export const when = (ms: number): number => 0.7 + ms * SLOW;
/** From where to where the plane flies, in a picture that is 400 wide. */
export const [FROM, TO] = [34, 372];
/** A slip falls for so long until the board has it. */
const FALLS = 0.42;

export interface Board {
  readonly plane: Moving;
  readonly stops: readonly { readonly x: number; readonly step: string; readonly done: Moving; readonly slip: Moving }[];
  /** For each tool: its lines, one after the other in the same place. */
  readonly rows: readonly (readonly { readonly text: string; readonly moves: Moving }[])[];
  readonly over: Moving;
}

/** How long the picture is, and the moment that stands on the page before it moves: the run is over. */
export function times(all: readonly Pick<Told, 'ms'>[]): { readonly over: number; readonly still: number; readonly seconds: number } {
  const over = when(all.reduce((sum, { ms }) => sum + ms, 0)) + FALLS + 0.7;
  return { over, still: over + 1, seconds: over + 3.4 };
}

export function board(all: readonly Told[], sheet: Sheet): Board {
  const { over, still, seconds } = times(all);
  const whole = all.reduce((sum, { ms }) => sum + ms, 0);
  let gone = 0;
  const ends = all.map(({ ms }) => (gone += ms));
  const x = (ms: number) => Math.round((FROM + 26 + (ms / whole) * (TO - FROM - 62)) * 10) / 10;
  const leaves = seconds - 0.3;
  const plane = new Track({ x: FROM }).to(when(0), when(whole) - when(0), { x: x(whole) }, 'even').to(when(whole), 1.1, { x: 440, y: -16 }, 'in');
  return {
    plane: sheet.add(plane, still),
    stops: all.map(({ step }, i) => {
      const at = when(ends[i]!);
      return {
        x: x(ends[i]!), step,
        done: sheet.add(new Track({ o: 0, s: 0.4 }).to(at, 0.25, { o: 1, s: 1 }, 'back').to(leaves, 0.3, { o: 0 }), still),
        slip: sheet.add(new Track({ o: 0, y: 0, r: -7 }).to(at, 0.08, { o: 1 }).to(at + 0.08, FALLS - 0.08, { y: 62, r: 4 }, 'in').to(at + FALLS, 0.05, { o: 0 }), still),
      };
    }),
    rows: (['span', 'line', 'words'] as const).map((tool, row) => all.map((one, i) => {
      // like the board of an airport: what stood there folds away, and the new line folds out, in all rows at nearly the same time
      const turns = (k: number) => when(ends[k]!) + FALLS + row * 0.07;
      const flap = new Track({ o: 0, sy: 0 }).to(turns(i) + 0.1, 0.01, { o: 1 }).to(turns(i) + 0.11, 0.17, { sy: 1 }, 'back');
      const away = i + 1 < all.length ? turns(i + 1) : leaves;
      return { text: one[tool], moves: sheet.add(flap.to(away, 0.1, { sy: 0 }, 'in').to(away + 0.1, 0.01, { o: 0 }), still) };
    })),
    over: sheet.add(new Track({ o: 0 }).to(over, 0.25, { o: 1 }, 'out').to(leaves, 0.3, { o: 0 }), still),
  };
}
