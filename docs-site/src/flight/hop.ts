/**
 * A short flight, as the picture of one feature: above, the plane goes over the steps in the sky. Below, on dark glass, stands
 * what is written down in the same moment. How it is drawn is in hop.css.
 */
import { drawing, safe, type Moves, type Picture, type World } from '../motion/iso.ts';
import { Track } from '../motion/track.ts';
import { rings, type Piece } from './chain.ts';
import { photo } from './photo.ts';

/** How large the picture is, where the glass begins, and how high the way of the plane is. */
export const [WIDE, HIGH, GLASS, ROUTE] = [400, 272, 132, 76];
/** How long the plane needs from one step to the next. */
const LEG = 1;
const n = (value: number) => String(Math.round(value * 10) / 10);
const put = (x: number, y: number, inner: string) => `<g transform="translate(${n(x)} ${n(y)})">${inner}</g>`;

/** A step, how long the plane stays over it, and how it ends when it does not simply work. */
export interface Stop { readonly name: string; readonly stays: number; readonly ends?: 'kept' | 'fatal' | 'open' }
export interface Hop {
  /** When it comes to each step and when it leaves, and where the step is. */
  readonly comes: readonly number[];
  readonly leaves: readonly number[];
  readonly x: readonly number[];
  /** `plane` is the address of its picture. */
  draw(follow: Moves, plane: string): string;
}
/** The real things that a picture can have (../real/pictures/), each with its address and its size. */
export type Things = Readonly<Record<'plane' | 'storm' | 'recorder', { readonly src: string; readonly width: number; readonly height: number }>>;

/** The plane goes over the steps. At the last one it rests until the picture is told, and flies on. Or it `falls`, or it is `gone` in one moment. */
export function hop(stops: readonly Stop[], { from = 0.9, rests = 0, end = 'on' }: { from?: number; rests?: number; end?: 'on' | 'falls' | 'gone' } = {}): Hop {
  const x = stops.map((_, i) => 74 + (i * 252) / (stops.length - 1));
  const [comes, leaves]: number[][] = [[], []];
  stops.forEach(({ stays }, i) => {
    comes!.push(i ? leaves![i - 1]! + LEG : from);
    leaves!.push(comes![i]! + stays);
  });
  const plane = new Track({ x: -50, y: 6 }).to(from - 0.9, 0.9, { x: x[0]!, y: 0 }, 'out');
  stops.slice(1).forEach((_, i) => plane.to(leaves![i]!, LEG, { x: x[i + 1]! }));
  const over = leaves!.at(-1)!;
  if (end === 'on') plane.to(over + rests, 1, { x: WIDE + 70, y: -18 }, 'in');
  if (end === 'falls') plane.to(over, 0.12, { r: -9 }).to(over + 0.12, 0.12, { r: 10 }).to(over + 0.24, 0.12, { r: -4 }).to(over + 0.36, 0.95, { x: x.at(-1)! + 34, y: 130, r: 78 }, 'in').to(over + 1.31, 0.05, { o: 0 });
  if (end === 'gone') plane.to(over, 0.12, { o: 0 });
  return {
    comes: comes!, leaves: leaves!, x,
    draw: (follow, paper) => `<path class="route" d="M8 ${ROUTE}H${WIDE - 8}"/>`
      + stops.map(({ name, ends = '' }, i) => put(x[i]!, ROUTE, `${plate(name)}<circle class="spot" r="4.5"/><circle class="spot is-done ${ends}" r="6" ${follow(new Track({ o: 0, s: 0.4 }).to(comes![i]!, 0.25, { o: 1, s: 1 }, 'back'))}/>`)).join('')
      + `<g ${follow(plane)}>${put(0, ROUTE - 16, `<image href="${paper}" ${Object.entries(photo(34)).map(([key, value]) => `${key}="${value}"`).join(' ')} transform="rotate(12)"/>`)}</g>`,
  };
}
const plate = (name: string) => { const wide = name.length * 7.6 + 18; return `<g class="plate" transform="translate(0 26)"><rect x="${n(-wide / 2)}" y="-10" width="${n(wide)}" height="21" rx="1.5"/><text y="4.6">${safe(name)}</text></g>`; };

/** A word that pops up over the plane. */
export function call(x: number, text: string, from: number, to: number, kind = ''): (follow: Moves) => string {
  const wide = text.length * 7.23 + 18;
  const at = Math.min(Math.max(x, wide / 2 + 6), WIDE - wide / 2 - 6);
  const track = new Track({ o: 0, y: 8, s: 0.7 }).to(from, 0.3, { o: 1, y: 0, s: 1 }, 'back').to(to, 0.2, { o: 0 });
  return (follow) => put(at, 24, `<g class="call ${kind}" ${follow(track)}><rect x="${n(-wide / 2)}" y="-12" width="${n(wide)}" height="24" rx="6"/><text y="4.3">${safe(text)}</text></g>`);
}

/** One event: what it is about, what became of it, and where and when the plane drops it. */
export interface Slip { readonly about: string; readonly value: string; readonly x: number; readonly at: number; readonly kind?: 'kept' | 'fatal' | 'hidden' }
const FALLS = 0.5;
/** The events as one chain: each one is tied to the one before it in the moment it comes. The middle of the chain is at `y`. */
export function chain(slips: readonly Slip[], y = 176): (follow: Moves) => string {
  const [GAP, TALL] = [13, 40];
  const wides = slips.map(({ about, value }) => Math.max(about.length * 6.4, value.length * 7.23) + 18);
  const all = wides.reduce((sum, wide) => sum + wide, GAP * (slips.length - 1));
  if (all > WIDE - 16) throw new Error(`The chain is ${Math.round(all)} wide: ${slips.map(({ value }) => value).join(' | ')}`);
  let left = (WIDE - all) / 2;
  const pieces: Piece[] = wides.map((wide, i) => {
    const x = left + wide / 2;
    left += wide + GAP;
    return { x, y: y + (i % 2 ? 2 : -2), r: i % 2 ? 1.4 : -1.4, wide, high: TALL };
  });
  return (follow) => slips.map(({ about, value, x, at, kind = '' }, i) => {
    const { x: to, y: down, r, wide } = pieces[i]!;
    const falls = new Track({ o: 0, x: x - to, y: ROUTE - 6 - down, r: -24, s: 0.35 }).to(at, 0.08, { o: 1 }).to(at, FALLS, { x: 0, y: 0, r: 0, s: 1 });
    const bar = kind === 'hidden' ? `<rect class="bar" x="${n((-value.length * 7.23) / 2 - 4)}" y="0" width="${n(value.length * 7.23 + 8)}" height="16" rx="2"/>` : '';
    const ring = i ? `<path class="ring" d="${rings([pieces[i - 1]!, pieces[i]!])}" ${follow(new Track({ o: 0 }).to(at + FALLS, 0.12, { o: 1 }))}/>` : '';
    return `${put(to, down, `<g ${follow(falls)}><g class="slip ${kind}" transform="rotate(${r})"><rect x="${n(-wide / 2)}" y="${-TALL / 2}" width="${n(wide)}" height="${TALL}" rx="1.5"/>${bar}<text class="about" y="-5.5">${safe(about)}</text><text y="12">${safe(value)}</text></g></g>`)}${ring}`;
  }).join('');
}

/** Words on the glass. They come at a moment, or stand there from the start. */
export function words(x: number, y: number, text: string, { from = 0, to, kind = '' }: { from?: number; to?: number; kind?: string } = {}): (follow: Moves) => string {
  const track = new Track({ o: from ? 0 : 1 });
  if (from) track.to(from, 0.2, { o: 1 }, 'out');
  if (to) track.to(to, 0.1, { o: 0 });
  return (follow) => `<text class="on-glass ${kind}" x="${n(x)}" y="${n(y)}"${from || to ? ` ${follow(track)}` : ''}>${safe(text)}</text>`;
}

/** The whole picture. The plane falls behind the glass. */
export function flown(world: World, seconds: number, one: Hop, { plane }: Things, { sky = [], glass }: { sky?: readonly ((follow: Moves) => string)[]; glass: readonly ((follow: Moves) => string)[] }): Picture {
  return drawing(world, [WIDE, HIGH], seconds, (follow) => `${one.draw(follow, plane.src)}${sky.map((draw) => draw(follow)).join('')}<path class="pane" d="M0 ${GLASS}H${WIDE}V${HIGH}H0Z"/>${glass.map((draw) => draw(follow)).join('')}`);
}
