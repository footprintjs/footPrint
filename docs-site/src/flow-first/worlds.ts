/** The place each part of the film is in: its sky, its light and its lines. Numbers only. The old way is grey fog, flow first is yellow paper. */
import { win } from '../film/math.ts';
import { T } from './script.ts';

type Rgb = readonly [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb;
interface World { readonly sky: Rgb; readonly glow: Rgb; readonly grid: Rgb; /** 1 = lines as on drawing paper, 0 = a tangle */ readonly order: number; /** 1 = on bright paper, 0 = in the dark */ readonly day: number }
const VIBE: World = { sky: rgb('#3b4049'), glow: rgb('#9aa1ac'), grid: rgb('#b4bac3'), order: 0, day: 0 };
const OLD: World = { sky: rgb('#1d2025'), glow: rgb('#565d68'), grid: rgb('#565d68'), order: 0, day: 0 };
const PLAN: World = { sky: rgb('#fcedbb'), glow: rgb('#fff9e3'), grid: rgb('#cfa445'), order: 1, day: 1 };
const LIVE: World = { sky: rgb('#fbe6a4'), glow: rgb('#fff4cf'), grid: rgb('#c99a38'), order: 1, day: 1 };
const STARS: World = { sky: rgb('#130604'), glow: rgb('#40160b'), grid: rgb('#6b3320'), order: 1, day: 0 };
/** [from when, how long it takes, what it becomes] */
const PLACES: readonly (readonly [number, number, World])[] = [[T.done + 0.6, 2.4, OLD], [T.tidy + 0.5, 0.5, PLAN], [T.walk - 0.4, 0.8, LIVE], [T.piles - 0.4, 0.8, PLAN], [T.rise + 0.1, 0.6, STARS]];

const mix = (a: Rgb, b: Rgb, u: number) => a.map((from, i) => Math.round(from + (b[i]! - from) * u)) as unknown as Rgb;
export function world(t: number): World {
  let now = VIBE;
  for (const [at, long, next] of PLACES) {
    const u = win(at, at + long, t);
    if (u > 0) now = { sky: mix(now.sky, next.sky, u), glow: mix(now.glow, next.glow, u), grid: mix(now.grid, next.grid, u), order: now.order + (next.order - now.order) * u, day: now.day + (next.day - now.day) * u };
  }
  return now;
}
export const css = (one: Rgb) => `rgb(${one.join(' ')})`;
