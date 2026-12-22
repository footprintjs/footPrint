/** What the two people of the film do: where they stand, their arms, their mood, and when they speak. Numbers only, so it can be tested without 3D. */
import { ease, lerp, win } from '../film/math.ts';
import { T } from './script.ts';

/** The arms: the left one forward and out, then the right one. */
const POSES = {
  rests: [0, -0.25, -0.9, 0.2],
  points: [-0.5, -1.5, -0.9, 0.2],
  looks: [0, -0.3, -1.5, 0.1], // at what is in the right hand
  frets: [-0.25, -2.85, -0.9, 0.2], // a hand to the head
  shrugs: [-0.5, -1.25, -0.5, 1.25],
  leads: [-0.6, -2.1, -0.6, 2.1], // as in front of an orchestra
  cheers: [0, -2.65, 0, 2.65],
} as const;
/** A place on the table, and which way one looks there. */
type Spot = readonly [x: number, z: number, turn: number];
const SHOP: Spot = [23.5, 0.9, -0.45];
const FRONT: Spot = [23.4, 3.3, -0.5];
const CHART: Spot = [20.6, 4.3, -0.3];
const FORK: Spot = [14, -2.9, -0.25];
const PILES: Spot = [16.8, 9.6, -0.3];
const AWAY: Spot = [27.6, -0.6, -1];
const DOOR: Spot = [24.4, -1.6, -0.4];
const HOME: Spot = [24.2, 0.9, -0.35];
/** The mood goes from -1, worried, to 1, glad. */
type Cue = readonly [when: number, spot: Spot, pose: keyof typeof POSES, mood: number];

export const CUES = {
  owner: [
    [-1, SHOP, 'rests', 1], [T.say - 0.2, SHOP, 'points', 1], [T.write + 0.5, SHOP, 'rests', 1], [T.done, SHOP, 'cheers', 1], [T.done + 1.1, SHOP, 'points', 0.8],
    [T.read + 1, SHOP, 'rests', 0.4], [T.forget, SHOP, 'shrugs', -0.4], [T.forget + 1.3, SHOP, 'rests', -0.7],
    [T.asks, FRONT, 'rests', -0.6], [T.dig, FRONT, 'frets', -1], [T.snap - 0.2, FRONT, 'shrugs', -1],
    [T.turn + 0.3, SHOP, 'leads', 0.4], [T.first, SHOP, 'rests', 1], [T.first + 0.8, SHOP, 'points', 1],
    [T.fill, CHART, 'rests', 1], [T.built, CHART, 'cheers', 1],
    [T.words, FORK, 'rests', 0.2], [T.tell + 1, FORK, 'frets', -0.7], [T.rule, FORK, 'points', 0.5], [T.shut, FORK, 'cheers', 1],
    [T.redone, PILES, 'rests', 1], [T.piles + 2.7, PILES, 'cheers', 1],
  ],
  customer: [
    [T.asks - 1, AWAY, 'looks', -0.4], [T.asks - 0.2, DOOR, 'looks', -0.5], [T.asks + 0.6, DOOR, 'shrugs', -0.8], [T.dig + 1, DOOR, 'looks', -1], [T.snap - 1.3, DOOR, 'shrugs', -1],
    [T.turn + 1, HOME, 'looks', 0.8], [T.ask - 0.1, HOME, 'shrugs', -0.8], [T.call, HOME, 'looks', -0.6], [T.redone + 0.2, HOME, 'cheers', 1],
  ],
} satisfies Record<string, readonly Cue[]>;
export type Who = keyof typeof CUES;

/** When they are in the picture. In between they change places. */
export const THERE: Readonly<Record<Who | 'shop' | 'home', readonly (readonly [from: number, until: number])[]>> = {
  owner: [[-1, T.walk - 0.2], [T.open + 0.2, T.rerun + 0.3], [T.piles - 0.3, T.rise + 0.8]],
  customer: [[T.asks - 0.1, T.turn + 0.3], [T.walk - 0.2, T.piles - 0.3]],
  shop: [[-1, T.turn + 0.5]],
  home: [[T.walk - 0.2, T.piles - 0.3]],
};
/** When they speak. What they say is in scene/talk.ts. */
export const SAYS = {
  owner: { wish: [T.say, T.done + 1.1], change: [T.done + 1.5, T.read + 1.6], reads: [T.first + 0.8, T.fill - 0.2], meant: [T.rule, T.shut] },
  customer: { asks: [T.asks + 0.6, T.dig + 1], waits: [T.snap - 1.2, T.turn + 0.2], again: [T.ask, T.words], thanks: [T.redone + 0.1, T.piles - 0.3] },
} as const satisfies Record<Who, Record<string, readonly [from: number, until: number]>>;

/** How long it takes to go from one cue to the next. */
export const MOVES = 0.7;
interface Stands { readonly x: number; readonly z: number; readonly turn: number; readonly mood: number; readonly arms: readonly number[]; /** 0..1 while it goes to another place */ readonly walks: number }
export function stands(who: Who, t: number): Stands {
  const cues: readonly Cue[] = CUES[who];
  const n = Math.max(0, cues.findLastIndex(([when]) => t >= when));
  const [now, before] = [cues[n]!, cues[Math.max(0, n - 1)]!];
  const gone = win(now[0], now[0] + MOVES, t);
  const u = ease.inOut(gone);
  const [x, z, turn] = now[1].map((on, i) => lerp(before[1][i]!, on, u)) as [number, number, number];
  return { x, z, turn, mood: lerp(before[3], now[3], u), arms: POSES[now[2]].map((on, i) => lerp(POSES[before[2]][i]!, on, u)), walks: now[1] === before[1] ? 0 : Math.sin(Math.PI * gone) };
}
