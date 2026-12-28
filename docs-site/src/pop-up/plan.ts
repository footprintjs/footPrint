/**
 * Where everything stands. The sheet is seen from above: x goes to the right, and z comes towards the reader. The steps stand
 * where the logo of footprintjs has its line, so from high above the whole chart is the logo.
 */
import { CatmullRomCurve3, Vector3 } from 'three';
import { clamp, ease, lerp, win } from '../film/math.ts';
import { T } from './script.ts';

/** From the picture of the logo, public/favicon.svg, to the sheet. */
export const onSheet = (x: number, y: number) => [x - 33, y - 31] as const;
export const SHEET = { wide: 66, long: 96, z: -4 };

export type Kind = 'end' | 'step' | 'rule';
export interface House { readonly id: string; readonly name: string; readonly code: string; readonly kind: Kind; readonly x: number; readonly z: number; readonly wide: number; readonly deep: number; readonly high: number }
const house = (id: string, name: string, code: string, kind: Kind, x: number, z: number, wide = 8.2): House => ({ id, name, code, kind, x, z, wide, deep: kind === 'rule' ? 5.6 : 4.4, high: kind === 'rule' ? 6.2 : 5.4 });
/** The steps, with the names that they have in order.ts. */
export const HOUSES: readonly House[] = [
  house('add', 'Add up', "flowChart('Add up', …)", 'end', -4.6, 20.4),
  house('tier', 'Set tier', ".addFunction('Set tier', …)", 'step', -3.9, 11.6),
  house('note', 'Write note', ".addFunction('Write note', …)", 'step', -1.6, 3.6),
  house('pick', 'Pick shipping', ".addDeciderFunction('Pick shipping', …)", 'rule', 0.4, -5, 11.4),
  house('express', 'Express', ".addFunctionBranch('express', 'Express', …)", 'step', -12.5, -19.5),
  house('standard', 'Standard', ".addFunctionBranch('standard', 'Standard', …)", 'step', 14.5, -18),
  house('day', 'Promise a day', ".addFunction('Promise a day', …)", 'end', -0.5, -34, 10.4),
];
export const houseOf = (id: string) => HOUSES.find((one) => one.id === id)!;
/** The order in which the houses stand up, and lie down. */
export const TURNS = ['add', 'tier', 'note', 'pick', 'standard', 'express', 'day'];
/** The function of each step as it stands in order.ts, in short lines and without `scope.`. */
export const CODE: Readonly<Record<string, readonly string[]>> = {
  add: ['total = prices', '  .reduce((sum, price)', '    => sum + price, 0)'],
  tier: ['tier = total > 100', "  ? 'premium'", "  : 'standard'"],
  note: ["note = 'Thank you!'"],
  pick: ['decide(scope, [{', '  when: { tier:', "    { eq: 'premium' } },", "  then: 'express', … }],", "  'standard')"],
  express: ["ship = 'express'"],
  standard: ["ship = 'standard'"],
  day: ['arrives =', "  ship === 'express'", "  ? 'tomorrow'", "  : 'in 5 days'"],
};
/** The one thing that is changed later. */
export const CHANGE = ['total > 100', 'total >= 100'] as const;

const main = [[-5, 34], [-4.8, 27], [-4.6, 20.4], [-4.3, 16], [-3.9, 11.6], [-2.7, 7.6], [-1.6, 3.6], [-0.3, -0.4], [0.4, -5], [0.5, -8.4]] as const;
const curve = (points: readonly (readonly [number, number])[]) => new CatmullRomCurve3(points.map(([x, z]) => new Vector3(x, 0, z)), false, 'centripetal');
export const WAYS = {
  standard: curve([...main, [4.6, -11.2], [10.6, -12.4], [14, -14.6], [14.5, -18], [14.4, -22.2], [11, -26.4], [4.4, -27.6], [0.2, -30], [-0.5, -34], [-0.2, -37.4], [1.6, -39.8]]),
  express: curve([...main, [-3.4, -11.4], [-9, -13], [-12.1, -15.8], [-12.5, -19.5], [-12.4, -23.6], [-9.6, -27], [-4.6, -27.8], [-1.1, -30], [-0.5, -34], [-0.2, -37.4], [1.6, -39.8]]),
};
export type Way = keyof typeof WAYS;
for (const way of Object.values(WAYS)) way.arcLengthDivisions = 400;
export const LONG = { standard: WAYS.standard.getLength(), express: WAYS.express.getLength() };
/** A place on a way, as far as it is from its beginning. Before the beginning and after the end it goes straight on. */
export function on(way: Way, far: number, to = new Vector3()): Vector3 {
  const u = far / LONG[way];
  if (u >= 0 && u <= 1) return WAYS[way].getPointAt(u, to);
  WAYS[way].getPointAt(clamp(u), to);
  to.z -= u < 0 ? far : 0; // the way begins straight, and ends where the customer waits
  return to;
}
/** Which way it goes there, as an angle around y. 0 is straight away from the reader. */
const [a, b] = [new Vector3(), new Vector3()];
export function heads(way: Way, far: number): number {
  on(way, far - 0.4, a);
  on(way, far + 0.4, b);
  return Math.atan2(a.x - b.x, a.z - b.z);
}
/** How far along a way a house is. */
export function farTo(way: Way, id: string): number {
  const { x, z } = houseOf(id);
  let [best, near] = [0, Infinity];
  for (let far = 0; far <= LONG[way]; far += 0.1) {
    on(way, far, a);
    const away = Math.hypot(a.x - x, a.z - z);
    if (away < near) [best, near] = [far, away];
  }
  return best;
}
const S = { add: farTo('standard', 'add'), tier: farTo('standard', 'tier'), note: farTo('standard', 'note'), pick: farTo('standard', 'pick'), standard: farTo('standard', 'standard'), day: farTo('standard', 'day') };
const F = { express: farTo('express', 'express'), day: farTo('express', 'day') };
export const FAR = { standard: S, express: { ...S, express: F.express, day: F.day } } as const;

/** One value of a list, that goes through all of them without a stop, and never further than the next one. */
export function glide(keys: readonly (readonly number[])[], at: number, which = 1): number {
  const n = keys.findIndex(([when]) => when! > at);
  if (n === 0) return keys[0]![which]!;
  if (n < 0) return keys.at(-1)![which]!;
  const step = (i: number) => (i < 0 || i >= keys.length - 1 ? 0 : (keys[i + 1]![which]! - keys[i]![which]!) / (keys[i + 1]![0]! - keys[i]![0]!));
  const pace = (i: number) => { const [p, q] = [step(i - 1), step(i)]; return p * q <= 0 ? 0 : (2 * p * q) / (p + q); };
  const [p, q] = [keys[n - 1]!, keys[n]!];
  const long = q[0]! - p[0]!;
  const u = (at - p[0]!) / long;
  const [u2, u3] = [u * u, u * u * u];
  return (2 * u3 - 3 * u2 + 1) * p[which]! + (u3 - 2 * u2 + u) * long * pace(n - 1) + (3 * u2 - 2 * u3) * q[which]! + (u3 - u2) * long * pace(n);
}

/** How far the order has walked in the story, and how far the next one. Behind the fork it takes its time, so that a reader sees which way it goes. */
const WALK = [[T.walks, 1], [T.add, S.add], [T.tier, S.tier], [T.note, S.note], [T.pick, S.pick], [T.pick + 0.15, S.pick + 9], [T.pick + 0.37, S.pick + 11.6], [T.way, S.standard], [T.day, S.day], [T.there, LONG.standard]] as const;
const NEXT = [[T.again, S.tier - 5], [T.again + 0.14, S.tier], [T.again + 0.3, S.pick], [T.again + 0.48, F.express], [T.again + 0.66, F.day], [T.glad, LONG.express]] as const;
export interface Walker { readonly way: Way; readonly far: number; readonly size: number; /** It walks round and round by itself. */ readonly loops?: boolean }
/** Where the order is. At the top of the page it walks by itself. */
export function walker(t: number, clock: number): Walker {
  if (t < T.folds + 0.1) {
    const far = (S.pick + 6 + clock * 2.4) % (LONG.standard + 4);
    return { way: 'standard', far, loops: true, size: (1 - win(T.folds - 0.1, T.folds + 0.1, t)) * win(0, 1.5, far) * (1 - win(LONG.standard, LONG.standard + 2, far)) };
  }
  if (t < T.again - 0.12) return { way: 'standard', far: glide(WALK, t), size: ease.back(win(T.walks - 0.06, T.walks + 0.06, t)) * (1 - win(T.fix, T.fix + 0.08, t)) };
  return { way: 'express', far: glide(NEXT, t), size: ease.back(win(T.again - 0.12, T.again, t)) * (1 - win(T.shuts, T.shuts + 0.1, t)) };
}

/** The prints on a way: from where to where they lie, how far back the feet have walked over them, and how much they have faded. */
export interface Trail { readonly from: number; readonly until: number; readonly back?: number; readonly gone?: number }
export type Trails = Partial<Readonly<Record<Way, Trail>>>;
export function trails(t: number, clock: number): Trails {
  if (t > T.logo || (t > T.folds + 0.1 && t < T.walks - 0.05)) return {};
  const now = walker(t, clock);
  if (now.way === 'standard') return { standard: { from: 1, until: now.size || t > T.there ? now.far - 0.6 : 0, ...(t > T.trace && { back: traced(t) }) } };
  return { standard: { from: 1, until: LONG.standard, back: 0, gone: win(T.again, T.again + 0.15, t) }, express: { from: S.tier - 5, until: now.far - 0.6 } };
}

/** How far a house stands up: 0 is flat on the sheet, and 1 is upright. */
export function stands(id: string, t: number): number {
  const turn = TURNS.indexOf(id);
  const down = (from: number, each: number, takes: number) => 1 - ease.inOut(win(from + turn * each, from + turn * each + takes, t));
  if (t < T.back) return down(T.folds, 0.045, 0.24);
  if (t < T.shuts) return ease.back(win(T.pops + turn * 0.075, T.pops + turn * 0.075 + 0.24, t));
  return down(T.shuts, 0.018, 0.2);
}
/** How far the sheet is in pieces, for a piece that comes off after `late` (0..1). */
export const torn = (t: number, late: number) => (t < 3.2 ? win(T.tears + late * 0.34, T.tears + late * 0.34 + 0.38, t) : 1 - ease.inOut(win(T.back + (1 - late) * 0.1, T.back + (1 - late) * 0.1 + 0.26, t)));

/** The moment when the code of a step falls into its box. The first ones take their time, so that a reader can read them. */
const BUILT: Readonly<Record<string, number>> = { add: 5.27, tier: 5.65, note: 5.93, pick: 6.13, express: 6.29, standard: 6.42, day: T.filled };
export const builtAt = (id: string) => BUILT[id]!;
export const BUILDS = Object.keys(BUILT);
/** How far a box has its colour: it is plain paper until its code is there. */
export const bright = (id: string, t: number) => (t < T.back ? 1 : win(builtAt(id), builtAt(id) + 0.16, t));
/** How far the road is laid: with the code of each box comes the piece that leads to it. */
export function laid(way: Way, t: number): number {
  if (t < T.back) return LONG[way] * (1 - ease.inOut(win(T.folds, T.flat - 0.1, t)));
  const boxes = (['add', 'tier', 'note', 'pick', way, 'day'] as const).map((id) => [builtAt(id), id === 'day' ? LONG[way] : FAR[way][id as 'add'] + 3] as const);
  return boxes.reduce((far, [at, until]) => lerp(far, until, ease.inOut(win(at + 0.02, at + 0.13, t))), 0) * (1 - ease.inOut(win(T.shuts, T.shuts + 0.2, t)));
}

/** The boxes that belong to the answer, as the walk back meets them. The note is not one of them. */
export const BECAUSE = ['day', 'standard', 'pick', 'tier', 'add'] as const;
/** When the feet that walk back land on each of these boxes. They stay there for a moment. */
const LANDS = { day: 0.26, standard: 0.68, pick: 1.08, tier: 1.46, add: 1.76 } as const;
export const landsAt = (id: (typeof BECAUSE)[number]) => T.trace + LANDS[id];
/** How far the sign of a box is up. It says what the record has about that step. */
export const reached = (t: number, id: (typeof BECAUSE)[number]) => ease.back(win(landsAt(id) - 0.01, landsAt(id) + 0.1, t));
const BACK = [[T.trace + 0.06, S.day + 6], ...BECAUSE.flatMap((id) => [[landsAt(id), S[id]], [landsAt(id) + 0.09, S[id]]])];
/** The way back: how far along the way the feet are. */
export const traced = (t: number) => glide(BACK, t);
const top = (id: string) => houseOf(id).high + 0.24;
const edge = (id: string) => houseOf(id).deep / 2 - 0.4;
/** Its jumps: from where to where on the way, how high it begins and ends, and how much higher it goes in between. */
const JUMPS = [
  [S.day + 5.4, S.day + edge('day'), 0, top('day'), 2.4], [S.day - edge('day'), S.day - 7, top('day'), 0, 1.6],
  [S.standard + 7.4, S.standard + edge('standard'), 0, top('standard'), 2.6], [S.standard - edge('standard'), S.standard - 7, top('standard'), 0, 1.6],
  [S.pick + 8, S.pick + edge('pick'), 0, top('pick'), 2.6], [S.pick - edge('pick'), S.tier + edge('tier'), top('pick'), top('tier'), 4.6], [S.tier - edge('tier'), S.add + edge('add'), top('tier'), top('add'), 2.4],
] as const;
/** How high the feet are there, and how much they fly (0..1). They run on the road, and jump from box to box. */
export function over(far: number): { readonly y: number; readonly flies: number } {
  const jump = JUMPS.find(([from, until]) => far < from && far > until);
  if (jump) { const [from, until, a, b, more] = jump; const u = (from - far) / (from - until); return { y: lerp(a, b, u) + more * 4 * u * (1 - u), flies: Math.min(1, 6 * u * (1 - u)) }; }
  const box = BECAUSE.find((id) => Math.abs(far - S[id]) <= edge(id) + 0.01);
  return { y: box ? top(box) : 0, flies: 0 };
}
