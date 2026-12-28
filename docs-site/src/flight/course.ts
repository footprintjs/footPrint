/** The two courses of the plane with the chain in a window that is wider than high: where each piece hangs, and where the plane flies. */
import { clamp, lerp } from '../film/math.ts';

type At = readonly [x: number, y: number];
/** Where the plane is when it lets go of piece `k`. Between two pieces and before the first one, too. */
export type Way = (k: number) => At;
/** So many pieces before the first one the plane is still outside of the window. */
export const OUTSIDE = -2.4;
interface Room { readonly wide: number; readonly high: number; readonly top: number; readonly notes: number }
interface Course { readonly cell: { readonly wide: number; readonly high: number }; readonly rows: readonly (readonly [x: number, y: number, turned: number])[]; readonly way: Way }

/** Along the ground, and then up beside the words. */
export function climb({ wide, high, top, notes }: Room, small: number): Course {
  const thick = clamp(high * 0.095, 54, 92);
  const [a, b, c, d]: readonly At[] = [[wide * 0.075, lerp(top + thick * 0.75, high - thick, 0.3)], [wide * 0.34, high * 0.99], [wide * 0.75, high * 1.02], [wide * 0.9 - small * 0.3, high * 0.14 + small * 0.5]] as [At, At, At, At];
  const on = (u: number): At => [0, 1].map((i) => a![i]! * (1 - u) ** 3 + 3 * b![i]! * u * (1 - u) ** 2 + 3 * c![i]! * u ** 2 * (1 - u) + d![i]! * u ** 3) as unknown as At;
  const [points, long] = [Array.from({ length: 161 }, (_, i) => on(i / 160)), [0]];
  points.forEach(([x, y], i) => i && long.push(long[i - 1]! + Math.hypot(x - points[i - 1]![0], y - points[i - 1]![1])));
  const pitch = long.at(-1)! / notes;
  const way: Way = (k) => {
    const far = Math.min(k, notes) * pitch;
    const after = Math.max(1, long.findIndex((one) => one >= far - 1e-6));
    const [from, to] = [points[after - 1]!, points[after]!];
    const u = (far - long[after - 1]!) / (long[after]! - long[after - 1]!); // before the first point it goes straight on
    return [lerp(from[0], to[0], u), lerp(from[1], to[1], u)];
  };
  const cell = { wide: clamp(pitch - 20, 100, 200), high: thick };
  const rows = Array.from({ length: notes }, (_, i) => {
    const [[x, y], before, after] = [way(i), way(i - 0.4), way(i + 0.4)];
    return [x, y, clamp(((Math.atan2(after[1] - before[1], after[0] - before[0]) * 180) / Math.PI) * 0.25, -11, 11)] as const;
  });
  return { cell, rows, way };
}

/** On a phone that lies on its side there is little room: up and down, so that two pieces can share it. */
export function zigzag({ wide, high, top, notes }: Room, small: number): Course {
  const step = (wide * 0.97 - small * 3) / (notes + 0.4);
  const cell = { wide: Math.min(150, step * 2 - 10), high: clamp((high - top - 44) / 2, 38, 60) };
  const [first, deep] = [top + 12 + cell.high / 2, cell.high + 13];
  const x = (k: number) => wide * 0.012 + cell.wide / 2 + k * step;
  const rows = Array.from({ length: notes }, (_, i) => [x(i), first + (i % 2 ? deep : 0), i % 2 ? 2 : -2] as const);
  return { cell, rows, way: (k) => [x(k) + Math.max(0, k - notes + 1) * (cell.wide / 2 + small * 1.4 - step), first + deep * (0.5 - 0.5 * Math.cos(Math.min(k, notes - 0.5) * Math.PI))] };
}
