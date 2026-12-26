/** The place each part of the film is in: its sky, its light and its lines. Numbers only. The old way is grey fog, flow first is ember. */
import { win } from '../film/math.ts';
import { T } from './script.ts';

type Rgb = readonly [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb;
interface World { readonly sky: Rgb; readonly glow: Rgb; readonly grid: Rgb; /** 1 = lines as on drawing paper, 0 = a tangle */ readonly order: number }
const VIBE: World = { sky: rgb('#3b4049'), glow: rgb('#9aa1ac'), grid: rgb('#b4bac3'), order: 0 };
const OLD: World = { sky: rgb('#1d2025'), glow: rgb('#565d68'), grid: rgb('#565d68'), order: 0 };
const PLAN: World = { sky: rgb('#4a1608'), glow: rgb('#c0481a'), grid: rgb('#ff9a63'), order: 1 };
const LIVE: World = { sky: rgb('#2e0e0a'), glow: rgb('#94361a'), grid: rgb('#b5562d'), order: 1 };
const STARS: World = { sky: rgb('#130604'), glow: rgb('#40160b'), grid: rgb('#6b3320'), order: 1 };
/** [from when, how long it takes, what it becomes] */
const PLACES: readonly (readonly [number, number, World])[] = [[T.done + 0.6, 2.4, OLD], [T.tidy + 0.5, 1.1, PLAN], [T.walk - 0.4, 0.8, LIVE], [T.piles - 0.4, 0.8, PLAN], [T.rise + 0.4, 1, STARS]];

const mix = (a: Rgb, b: Rgb, u: number) => a.map((from, i) => Math.round(from + (b[i]! - from) * u)) as unknown as Rgb;
export function world(t: number): World {
  let now = VIBE;
  for (const [at, long, next] of PLACES) {
    const u = win(at, at + long, t);
    if (u > 0) now = { sky: mix(now.sky, next.sky, u), glow: mix(now.glow, next.glow, u), grid: mix(now.grid, next.grid, u), order: now.order + (next.order - now.order) * u };
  }
  return now;
}
export const css = (one: Rgb) => `rgb(${one.join(' ')})`;
