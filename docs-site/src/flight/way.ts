/**
 * The way of the plane through the sky: where its signs stand, where it waits for the events of a step, and how it is
 * held at each moment. Pure numbers: the build draws the sky with them, and the page flies the plane.
 */
import { clamp, ease, lerp, win } from '../film/math.ts';
import type { Pose } from './fold.ts';

type At = readonly [x: number, y: number];
/** From one place to the next, with the two points that bend the way. */
type Leg = readonly [from: At, a: At, b: At, to: At];

/** Seconds from one event to the next, and for the way from one step to the next. */
export const [BEAT, WALK] = [0.56, 0.95];

/** What happens when: the moment of each event, how long the plane is at each step, and from when to when the weather is bad. */
export interface Times {
  readonly stays: readonly (readonly [from: number, to: number])[];
  readonly storm: readonly [from: number, to: number];
  readonly end: number;
}

interface Plan {
  readonly size: At;
  /** Half of the width of the sheet that the plane is folded from. */
  readonly plane: number;
  /** For each step of the run, and for the one that is not taken: where its sign stands. */
  readonly signs: readonly At[];
  readonly legs: readonly Leg[];
  /** The way that this run did not take. */
  readonly other: Leg;
}
/** How thick the lines of the plane are when its sheet is so large. */
export const inkOf = (size: number): number => 0.7 + size / 38;
const bend = (from: At, to: At, first: At, last: At): Leg => [from, [from[0] + first[0], from[1] + first[1]], [to[0] - last[0], to[1] - last[1]], to];

export const PLANS: Readonly<Record<'wide' | 'narrow', Plan>> = {
  wide: {
    size: [1200, 250], plane: 60,
    signs: [[250, 174], [600, 174], [950, 142], [950, 226]],
    legs: [
      bend([-260, 226], [250, 84], [280, 6], [130, -46]),
      bend([250, 84], [600, 84], [130, -46], [130, -46]),
      bend([600, 84], [950, 54], [130, -46], [130, -38]),
      bend([950, 54], [1470, -110], [130, -38], [140, -60]),
    ],
    other: bend([660, 114], [868, 222], [90, 20], [80, 38]),
  },
  narrow: {
    size: [400, 262], plane: 34,
    signs: [[70, 158], [199, 158], [328, 126], [328, 226]],
    legs: [
      bend([-70, 200], [70, 96], [70, 0], [48, -28]),
      bend([70, 96], [199, 96], [48, -28], [48, -28]),
      bend([199, 96], [328, 62], [48, -28], [48, -24]),
      bend([328, 62], [470, -40], [48, -24], [40, -30]),
    ],
    other: bend([226, 120], [288, 218], [30, 14], [34, 40]),
  },
};

/** A place on a leg. */
export const on = ([a, b, c, d]: Leg, u: number): At => [0, 1].map((i) => a[i]! * (1 - u) ** 3 + 3 * b[i]! * u * (1 - u) ** 2 + 3 * c[i]! * u ** 2 * (1 - u) + d[i]! * u ** 3) as unknown as At;
const n = (value: number) => String(Math.round(value * 10) / 10);
/** A leg, or its first part, as a line. */
export function line(leg: Leg, from = 0, to = 1): string {
  const steps = Math.max(2, Math.ceil(24 * (to - from)));
  return Array.from({ length: steps + 1 }, (_, i) => `${i ? 'L' : 'M'}${on(leg, lerp(from, to, i / steps)).map(n).join(' ')}`).join('');
}

/** Which leg the plane is on, and how far. */
export function where({ stays }: Times, t: number): readonly [leg: number, u: number] {
  const leg = stays.findIndex(([from]) => t < from);
  if (leg === 0) return [0, ease.out(win(stays[0]![0] - 1.3, stays[0]![0], t))];
  if (leg < 0) return [stays.length, ease.inOut(win(stays.at(-1)![1], stays.at(-1)![1] + 2.2, t))];
  return [leg, ease.inOut(win(stays[leg - 1]![1], stays[leg]![0], t))];
}

/** How the plane is held at the moment `t`. */
export function pose(plan: Plan, times: Times, t: number): Pose {
  const [leg, u] = where(times, t);
  const way = plan.legs[leg]!;
  const [at, before, after] = [on(way, u), on(way, Math.max(0, u - 0.03)), on(way, Math.min(1, u + 0.03))];
  /** It only leans while it goes. Over a sign it is held still. */
  const goes = clamp(4 * u * (1 - u) * 1.4);
  const climbs = (Math.atan2(after[1] - before[1], after[0] - before[0]) * 180) / Math.PI;
  const [from, to] = times.storm;
  const shakes = win(from, from + 0.12, t) * (1 - win(to, to + 0.3, t)) * (plan.plane / 34);
  const wind = (speed: number) => Math.sin(t * speed);
  return {
    fold: 1,
    at: [at[0] + shakes * 2.6 * wind(43), at[1] + shakes * 4 * wind(31) + 2 * wind(2.1)],
    size: plan.plane,
    tip: 48,
    turn: -36 + goes * 10,
    bank: -6 - goes * 16 + shakes * 13 * wind(37),
    spin: clamp(climbs, -50, 40) * goes * 0.7 + shakes * 5 * wind(29) + 4,
  };
}
/** The way it has already flown. */
export function flownWay(plan: Plan, times: Times, t: number): string {
  const [leg, u] = where(times, t);
  return plan.legs.slice(0, leg).map((one) => line(one)).join('') + (u > 0.01 ? line(plan.legs[leg]!, 0, u) : '');
}
export type { Plan };
