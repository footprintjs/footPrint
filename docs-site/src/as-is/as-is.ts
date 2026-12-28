/** One algorithm, drawn once: as a plan, and as the app that it is. The values come from a real run of `../first/first.ts`. */
import { first } from '../first/first.ts';
import { sure } from '../kinds/tape.ts';

type Sign = 'end' | 'step' | 'choice';
type Place = readonly [x: number, y: number];
interface Box { readonly sign: Sign; readonly name: string; readonly shows?: string; readonly at: Place; /** Did the run come here? */ readonly ran: boolean; /** Which stop of the run it is. */ readonly nth: number }
/** A line of the plan. `ran` is when the run went along it. */
interface Way { readonly points: readonly Place[]; readonly ran?: number }
export interface Drawing { readonly size: Place; readonly boxes: readonly Box[]; readonly ways: readonly Way[] }

const SIZE: Readonly<Record<Sign, Place>> = { end: [118, 48], step: [142, 60], choice: [196, 104] };
/** Half of a box, as the ways need it. */
export const half = (sign: Sign): Place => [SIZE[sign][0] / 2, SIZE[sign][1] / 2];

export interface AsIs { readonly wide: Drawing; readonly narrow: Drawing; /** What the record says about the fork. */ readonly said: string }

/** `source` is the text of `../first/first.ts`: the names of the boxes and the total that goes in must stand there. */
export async function asIs(source: string): Promise<AsIs> {
  const lines: string[] = [];
  await first((line) => void lines.push(line));
  const wrote = (key: string) => lines.map((line) => line.match(`Write (${key}) = "(.+)"`)).find(Boolean)?.slice(1).join(' = ') ?? '';
  const [tier, ship, said] = [wrote('tier'), wrote('ship'), lines.find((line) => line.includes('✓')) ?? ''];
  const total = source.match(/input: \{ (total: \d+) \}/)?.[1]?.replace(':', ' =') ?? '';
  sure('as-is', Boolean(tier && ship && total) && said.includes('chose Express') && ["'Set tier'", "'Pick shipping'", "'Express'", "'Standard'"].every((name) => source.includes(name)));

  const drawing = (size: Place, [start, set, pick, express, standard, done]: readonly Place[], down: boolean): Drawing => {
    const boxes: readonly Box[] = [
      { sign: 'end', name: 'Start', shows: total, at: start!, ran: true, nth: 0 },
      { sign: 'step', name: 'Set tier', shows: tier, at: set!, ran: true, nth: 1 },
      { sign: 'choice', name: 'Pick shipping', shows: `${tier.split(' = ')[1]} ✓`, at: pick!, ran: true, nth: 2 },
      { sign: 'step', name: 'Express', shows: ship, at: express!, ran: true, nth: 3 },
      { sign: 'step', name: 'Standard', at: standard!, ran: false, nth: 3 },
      { sign: 'end', name: 'Done', at: done!, ran: true, nth: 4 },
    ];
    /** From the edge of one box to the edge of another one, around at most two corners. */
    const way = (a: number, b: number, ran?: number): Way => {
      const [from, to] = [boxes[a]!, boxes[b]!];
      const [[x, y], [u, v]] = [from.at, to.at];
      const [out, into] = [half(from.sign), half(to.sign)];
      const points: readonly Place[] = down
        ? from.sign === 'choice' ? [[x + Math.sign(u - x) * out[0], y], [u, y], [u, v - into[1]]] : [[x, y + out[1]], ...(x === u ? [] : [[x, v - into[1] - 26], [u, v - into[1] - 26]] as Place[]), [u, v - into[1]]]
        : from.sign === 'choice' ? [[x, y + Math.sign(v - y) * out[1]], [x, v], [u - into[0], v]] : [[x + out[0], y], ...(y === v ? [] : [[u - into[0] - 30, y], [u - into[0] - 30, v]] as Place[]), [u - into[0], v]];
      return { points, ...(ran === undefined ? {} : { ran }) };
    };
    return { size, boxes, ways: [way(0, 1, 0), way(1, 2, 1), way(2, 4), way(4, 5), way(2, 3, 2), way(3, 5, 3)] };
  };
  return {
    wide: drawing([1180, 330], [[74, 165], [274, 165], [520, 165], [786, 62], [786, 268], [1080, 165]], false),
    narrow: drawing([358, 640], [[179, 40], [179, 156], [179, 290], [78, 430], [280, 430], [179, 560]], true),
    said,
  };
}

/** Places along a way, one for each foot, with where they look. */
export function feet(points: readonly Place[], every = 17): readonly { readonly x: number; readonly y: number; readonly turn: number; readonly left: boolean }[] {
  const all: { x: number; y: number; turn: number; left: boolean }[] = [];
  let over = every / 2;
  for (let i = 1; i < points.length; i++) {
    const [[x, y], [u, v]] = [points[i - 1]!, points[i]!];
    const long = Math.hypot(u - x, v - y);
    const [dx, dy] = [(u - x) / long, (v - y) / long];
    for (; over < long; over += every) all.push({ x: x + dx * over, y: y + dy * over, turn: Math.round((Math.atan2(dy, dx) * 180) / Math.PI) + 90, left: all.length % 2 === 0 });
    over -= long;
  }
  return all;
}
