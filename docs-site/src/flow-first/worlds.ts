/** The place each part of the film is in: its sky, its light and its lines. Numbers only. */
import { win } from '../film/math.ts';
import { T } from './script.ts';

type Rgb = readonly [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb;
interface World { readonly sky: Rgb; readonly glow: Rgb; readonly grid: Rgb; /** 1 = lines as on drawing paper, 0 = a tangle */ readonly order: number }
const VIBE: World = { sky: rgb('#4b1530'), glow: rgb('#d9592f'), grid: rgb('#e58a5a'), order: 0 };
const OLD: World = { sky: rgb('#24120f'), glow: rgb('#6b3320'), grid: rgb('#5b3a30'), order: 0 };
const PLAN: World = { sky: rgb('#0a1a5c'), glow: rgb('#2a50d8'), grid: rgb('#5f83ee'), order: 1 };
const LIVE: World = { sky: rgb('#1b1046'), glow: rgb('#6a3cb0'), grid: rgb('#5a45a0'), order: 1 };
const STARS: World = { sky: rgb('#050818'), glow: rgb('#141d55'), grid: rgb('#33457f'), order: 1 };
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
