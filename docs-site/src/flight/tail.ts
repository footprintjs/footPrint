/** The chain behind the plane while a run flies: each event drops one piece, and the pieces follow the plane on its way. Pure numbers. */
import { ease, win } from '../film/math.ts';
import { on, where, type Plan, type Times } from './way.ts';

type At = readonly [x: number, y: number];
/** One piece: where it is, how far it is turned in degrees, and how large it is, from 0 before its event to 1. */
export interface Bit { readonly x: number; readonly y: number; readonly r: number; readonly s: number }
/** How far it is from one piece to the next, and from the middle of the plane to the first one. */
const [PITCH, BEHIND, DROPS] = [0.35, 1.05, 0.24];

interface Ruler { readonly points: readonly At[]; readonly long: readonly number[] }
const PARTS = 40;
const rulers = new WeakMap<Plan, Ruler>();
/** The whole way of the plane in small parts, and how long it is up to each of them. */
function ruler(plan: Plan): Ruler {
  const known = rulers.get(plan);
  if (known) return known;
  const points = plan.legs.flatMap((leg, i) => Array.from({ length: PARTS + (i ? 0 : 1) }, (_, k) => on(leg, (k + (i ? 1 : 0)) / PARTS)));
  const long = [0];
  points.forEach(([x, y], i) => i && long.push(long[i - 1]! + Math.hypot(x - points[i - 1]![0], y - points[i - 1]![1])));
  const made = { points, long };
  rulers.set(plan, made);
  return made;
}

/** The pieces at the moment `t`. `drops` says when each event happens. */
export function tail(plan: Plan, times: Times, drops: readonly number[], t: number): readonly Bit[] {
  const { points, long } = ruler(plan);
  const [leg, u] = where(times, t);
  const on = Math.min(points.length - 1, (leg + u) * PARTS);
  const flown = long[Math.floor(on)]! + (on % 1) * ((long[Math.floor(on) + 1] ?? 0) - long[Math.floor(on)]!);
  /** The newest piece pushes all others back. */
  const comes = drops.map((when) => ease.out(win(when, when + DROPS, t)));
  let after = 0;
  return comes.map((_, i) => comes.length - 1 - i).map((i) => {
    const far = flown - plan.plane * (BEHIND + PITCH * after);
    after += comes[i]!;
    const next = Math.max(1, long.findIndex((one) => one >= far));
    const [[ax, ay], [bx, by]] = [points[next - 1]!, points[next]!];
    const part = (far - long[next - 1]!) / (long[next]! - long[next - 1]!); // before the start it goes straight on
    return { x: ax + (bx - ax) * part, y: ay + (by - ay) * part, r: (Math.atan2(by - ay, bx - ax) * 180) / Math.PI, s: comes[i]! };
  }).reverse();
}

const n = (value: number) => value.toFixed(1);
export const placed = ({ x, y, r, s }: Bit): string => `translate(${n(x)} ${n(y)}) rotate(${n(r)}) scale(${s.toFixed(2)})`;
/** The thread through all pieces that are there. */
export const thread = (bits: readonly Bit[]): string => { const there = bits.filter(({ s }) => s); return there.length ? `M${there.map(({ x, y }) => `${n(x)} ${n(y)}`).join('L')}` : ''; };
/** One piece as SVG, around its middle. */
export const bit = ({ plane }: Plan, kind: string): string => `<rect class="bit ${kind}" x="${n(plane * -0.13)}" y="${n(plane * -0.11)}" width="${n(plane * 0.26)}" height="${n(plane * 0.22)}" rx="${n(plane * 0.04)}"/>`;
