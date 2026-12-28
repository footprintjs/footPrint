/** The light of each part of the story. */
import { ease, lerp, win } from '../film/math.ts';
import { T } from './script.ts';

export type Tint = readonly [red: number, green: number, blue: number];
export const hex = (code: string) => [1, 3, 5].map((i) => parseInt(code.slice(i, i + 2), 16)) as unknown as Tint;
export const mix = (a: Tint, b: Tint, much: number) => a.map((one, i) => lerp(one, b[i]!, much)) as unknown as Tint;
export const css = (tint: Tint) => `rgb(${tint.map(Math.round).join(' ')})`;
/** How bright a colour is for the eye, from 0 to 1. */
export const shines = (tint: Tint) => tint.reduce((sum, one, i) => sum + [0.2126, 0.7152, 0.0722][i]! * (one <= 10 ? one / 3294.6 : ((one / 255 + 0.055) / 1.055) ** 2.4), 0);

const [EMBER, GREY, SKY, EVENING, PAPER] = ['#b5471c', '#3a3e46', '#a9dcf2', '#f7b469', '#fcf1cd'].map(hex) as [Tint, Tint, Tint, Tint, Tint];
/** When, what is behind, and how much of the colour is gone. */
const DAYS: readonly (readonly [when: number, behind: Tint, grey: number])[] = [
  [0, EMBER, 0], [1.6, EMBER, 0], [2.1, GREY, 1], [T.back - 0.1, GREY, 1], [T.whole, SKY, 0], [T.trace - 0.12, SKY, 0], [T.trace + 0.33, EVENING, 0], [T.opens - 0.2, EVENING, 0], [T.opens + 0.3, SKY, 0], [T.shuts - 0.09, SKY, 0], [T.logo + 0.2, PAPER, 0],
];
/** What is behind the sheet, how much of the colour is gone, and whether the words are dark on it. */
export interface Light { readonly behind: Tint; readonly grey: number; readonly dark: boolean }
export function light(t: number): Light {
  const n = Math.max(1, DAYS.findIndex(([when]) => when > t) < 0 ? DAYS.length - 1 : DAYS.findIndex(([when]) => when > t));
  const [[from, a, g], [until, b, h]] = [DAYS[n - 1]!, DAYS[n]!];
  const much = ease.inOut(win(from, until, t));
  const behind = mix(a, b, much);
  return { behind, grey: lerp(g, h, much), dark: shines(behind) > 0.2 }; // there dark words can be read as well as pale ones
}
