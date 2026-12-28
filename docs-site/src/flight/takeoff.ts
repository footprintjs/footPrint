/**
 * How the plan on paper takes off into the real world, and what is new about its notes. The sheet folds itself into a
 * plane while the page of paper tears away under it. In the usual way it throws out loose notes: they fall on the ground
 * in a heap, and a second job sorts them. Here the same notes come out of it as one chain, while it still flies.
 * Every part is a pure function of the moment `t` and the size of the stage. The ground is seen from above.
 */
import { clamp, ease, lerp, rng, win } from '../film/math.ts';
import type { Sides } from './chain.ts';
import { climb, OUTSIDE, zigzag, type Way } from './course.ts';
import type { Pose } from './fold.ts';

/** The words in the real world, one after the other: from when until when each of them can be read. They wait until a cloud has passed. */
export const SAYS = [[2.3, 4.5], [5.47, 8.2], [8.5, 11.3], [12.27, Infinity]] as const;
/** At first the page of paper stands still for a while, so that one can read it. The film begins with that, before 0. */
export const [HOLD, END] = [0.8, 15.5];
/** The paper of the page is so high, in windows, and the page goes on by so many windows in one second. */
export const [COVER, SPEED] = [1.12, 0.52];

/** The stage in the window. `top` is where the words end, and `side` where they end at the right. */
export interface Stage { readonly wide: number; readonly high: number; readonly top: number; readonly side: number; readonly beside: boolean; readonly notes: number }
type Held = readonly [x: number, y: number, turned: number];
export interface Layout {
  /** One piece of the chain, and how large a loose note is beside it. */
  readonly cell: { readonly wide: number; readonly high: number };
  readonly slip: number;
  /** For each note: where it is in the chain, in the heap, and when somebody has sorted it. */
  readonly rows: readonly Held[];
  readonly heap: readonly Held[];
  readonly sorted: readonly Held[];
  /** The stopwatch and the memory of the second job: their middles, and how wide each of them is. */
  readonly costs: readonly [watch: Held, memory: Held];
  readonly sides: Sides;
  /** Where the plane is when it lets go of note `k`, and how large it is. */
  readonly way: Way;
  readonly small: number;
}

/** The plane throws out note `i`, and somebody picks it up again, in no good order. */
const PICKS = [7, 8, 4, 6, 2, 5, 0, 3, 1];
const [THROWN, PICKED] = [(i: number) => 5.6 + i * 0.19, (i: number) => 8.85 + PICKS.indexOf(i) * 0.24];
const [FALLS, LIFTED] = [0.95, 0.5];
/** From when on the plane is over the ground, and when it is back in the sky. In both moments a cloud fills the window. */
export const [DOWN, GONE] = [5, 11.8];
/** How many notes the plane has let go of when the chain comes. */
const letGo = (t: number, all: number) => { const u = win(GONE + 0.2, 15, t); return lerp(OUTSIDE, all, u + Math.sin(u * Math.PI) * 0.05); };

export function layout(stage: Stage): Layout {
  const { wide, high, top, beside, notes } = stage;
  const random = rng(11);
  const jitter = () => random() * 2 - 1;
  const small = beside ? clamp(Math.min(wide * 0.05, high * 0.11), 32, 84) : clamp(wide * 0.1, 30, 58);
  const low = beside && high - top < 260;
  const chain = beside ? (low ? zigzag(stage, small) : climb(stage, small)) : garland(stage, small);
  const { cell } = chain;

  const slip = beside ? (low ? 0.74 : 0.94) : (wide * 0.47) / cell.wide;
  const [long, thick] = [cell.wide * slip, cell.high * slip];
  const room = high - top;
  const sorted = Array.from({ length: notes }, (_, i): Held => (beside
    ? [wide * 0.045 + long / 2 + (i % 3) * Math.min(long * 1.22, wide * 0.18), lerp(top + 14 + thick / 2, high - 22 - thick / 2, Math.floor(i / 3) / 2), 0]
    : [8 + long / 2, lerp(top + 12 + thick / 2, high - 14 - thick / 2, i / (notes - 1)), 0]));
  /** A watch is a little less than half as wide as a memory module, as they are on a real table. */
  const memory = beside ? clamp(Math.min(wide * 0.17, high * 0.34), 110, 300) : Math.min(wide * 0.42, room * 0.46);
  const watch = memory * 0.56;
  const costs: Layout['costs'] = beside
    ? [[wide * 0.665, high * 0.24, watch], [wide * 0.665 + watch * 0.5 + wide * 0.03 + memory / 2, high * 0.24, memory]]
    : [[wide * 0.74, top + 8 + watch / 2, watch], [wide * 0.74, top + 8 + watch + memory * 0.2, memory]];
  /** The heap is seen from above: notes over notes, each one turned as it fell. */
  const [cx, cy] = beside ? [wide * 0.79, lerp(high * 0.24 + watch * 0.6, high, 0.5)] : [wide * 0.73, lerp(top + watch + memory * 0.36, high, 0.5)];
  const [rx, ry] = beside ? [Math.min(long * 0.42, wide * 0.09), Math.max(8, (high - cy) * 0.34)] : [wide * 0.035, Math.max(6, (high - cy) * 0.42)];
  const heap = Array.from({ length: notes }, (_, i): Held => {
    const [a, far] = [i * 2.4 + random(), Math.sqrt((i + 0.5) / notes)];
    return [cx + Math.cos(a) * rx * far, cy + Math.sin(a) * ry * far, (i % 2 ? 1 : -1) * (beside ? 8 + random() * 46 : 5 + random() * 30) + jitter() * 4];
  });
  return { cell, slip, rows: chain.rows, heap, sorted, costs, way: chain.way, sides: beside ? (low ? [0.32, -0.32] : [0, 0]) : [0.43, 0.43], small };
}

/** In a narrow window the chain hangs down, and it swings a little from side to side. */
function garland({ wide, high, top, notes }: Stage, small: number): Pick<Layout, 'cell' | 'rows' | 'way'> {
  const pitch = clamp((high - top - 20) / notes, 24, 84);
  const cell = { wide: clamp(wide * 0.62, 206, 380), high: pitch - clamp(pitch * 0.26, 6, 14) };
  const left = Math.max(8, wide * 0.03);
  const swing = Math.max(0, Math.min(wide * 0.09, (wide - left - cell.wide - small * 2.4) / 2));
  const x = (k: number) => left + cell.wide / 2 + swing * (1 + Math.sin(k * 0.95 - 0.6));
  const y = (k: number) => top + 10 + cell.high / 2 + k * pitch;
  const rows = Array.from({ length: notes }, (_, i): Held => [x(i), y(i), Math.cos(i * 0.95 - 0.6) * -2.4]);
  return {
    cell, rows,
    way: (k) => {
      const now = clamp(k, 0, notes - 1);
      const beside = x(now) + cell.wide / 2 + small * 1.05;
      const comes = win(OUTSIDE, 0, k);
      return [lerp(-small * 2, beside, comes), Math.min(y(now) + cell.high * 0.55, high - small * 1.4)];
    },
  };
}

/** How the paper is held: the flat sheet, the plane in the sky, the one that throws notes, and the one with the chain. */
export function paperAt(stage: Stage, plan: Layout, t: number): Pose {
  const { wide, high, top, beside, notes } = stage;
  const room = high - top;
  const wind = Math.sin(t * 2.6);
  if (t < DOWN + 0.2) {
    const sheet = beside
      ? { x: wide * 0.7, y: high * 0.48, size: Math.min(wide * 0.155, high * 0.36) }
      : { x: wide / 2, y: top + room * 0.46, size: Math.min(wide * 0.31, room * 0.42) };
    const [holds, glides, leaves] = [ease.inOut(win(0.9, 2.4, t)), ease.inOut(win(2.1, 3.6, t)), win(4.3, DOWN + 0.15, t) ** 2];
    const sway = Math.sin((t - 2.3) * 1.5) * glides;
    // the plane is longer than the sheet was wide, so it is held a little further away
    const size = sheet.size * lerp(1, beside ? 0.96 : 0.84, holds) * lerp(1, 0.7, leaves);
    const x = sheet.x + (beside ? 0 : wide * 0.05 * holds) + sway * size * 0.1;
    return {
      fold: win(-0.3, 2.3, t), size,
      tip: 50 * holds + 6 * sway, turn: -36 * holds - 8 * sway, bank: -8 * holds - 16 * sway - leaves * 24, spin: -4 * (1 - holds) - 5 * sway + leaves * 26,
      at: [lerp(x, wide + sheet.size * 1.5, leaves), sheet.y - sway * sheet.size * 0.12 + leaves * room * 0.42],
    };
  }
  if (t < GONE) {
    // quickly to the place, slowly over it, and out
    const u = 0.46 * ease.out(win(DOWN + 0.2, 5.85, t)) + 0.38 * win(5.55, 7.4, t) + 0.16 * win(7.1, 7.8, t) ** 2;
    const size = beside ? plan.small * 1.25 : clamp(wide * 0.15, 38, 90);
    // below the words, and up when they are over
    const y = (at: number) => lerp(top + size * 0.95, beside ? high * 0.2 : top + size * 0.8, ease.inOut(win(0.4, 1, at))) + Math.sin(at * 9) * size * 0.1;
    const long = wide + size * 3.6;
    const slope = (Math.atan2(y(Math.min(1, u + 0.02)) - y(Math.max(0, u - 0.02)), long * 0.04) * 180) / Math.PI;
    return { fold: 1, at: [lerp(-size * 1.8, wide + size * 1.8, u), y(u)], size, tip: 30, turn: -14, bank: -6 + wind * 8, spin: slope * 0.8 };
  }
  const k = letGo(t, notes);
  const [at, before, after] = [plan.way(k), plan.way(k - 0.12), plan.way(k + 0.12)];
  const slope = (Math.atan2(after[1] - before[1], after[0] - before[0] || 1e-6) * 180) / Math.PI;
  const flies = 1 - win(notes - 0.8, notes, k);
  const down = beside ? 0 : ease.inOut(win(-0.4, 0.5, k));
  return {
    fold: 1, at: [at[0], at[1] + wind * 3 * flies], size: plan.small, tip: 47,
    turn: lerp(-18, 46, down), bank: -8 + wind * 7 * flies + (beside ? slope * 0.2 : Math.cos(k * 0.95 - 0.6) * 18 * down * flies),
    spin: beside ? clamp(slope, -75, 40) * 0.8 : lerp(0, Math.cos(k * 0.95 - 0.6) * -10 * flies, down),
  };
}
/** How high the paper is over what lies below it: the sheet lies on the page, and then it lifts off. */
export const heightAt = (stage: Stage, t: number): number => (t < DOWN ? lerp(2, 0.2 * Math.min(stage.wide, stage.high), ease.inOut(win(-0.4, 1.4, t))) : 0.24 * Math.min(stage.wide, stage.high));

export interface Shown {
  readonly x: number; readonly y: number; readonly r: number; readonly s: number; readonly o: number;
  /** How far it has found its place. */
  readonly laid: number;
  /** How high it is over the ground, how it is tipped to both sides in degrees, and how far its ends are bent up. */
  readonly up: number; readonly tips: readonly [number, number]; readonly bent: number;
}
/** Where a note is, how it is held, how large and how clear it is. */
export function noteAt(stage: Stage, plan: Layout, i: number, t: number): Shown {
  if (t >= GONE) {
    const k = letGo(t, stage.notes);
    const [x, y, r] = plan.rows[i]!;
    const out = win(i + 0.12, i + 0.95, k);
    const comes = ease.out(out);
    const from = plan.way(i + 0.12);
    /** It swings for a while after the plane has let go of it. */
    const swings = Math.sin((k - i) * 3.4) * Math.exp((i - k) * 0.55) * (1 - win(stage.notes - 0.8, stage.notes, k));
    return {
      x: lerp(from[0], x, comes) + swings * 3, y: lerp(from[1], y, comes) + swings * 7 * comes, r: r + swings * 6, s: lerp(0.2, 1, comes), o: win(0, 0.25, out), laid: 1,
      up: 0, tips: [swings * 30 + (i % 2 ? 2.4 : -2.4), swings * 20 + (i % 3) * 2 - 2], bent: 2 + swings * 9 + (i % 3),
    };
  }
  const [falls, lifted] = [win(THROWN(i), THROWN(i) + FALLS, t), ease.inOut(win(PICKED(i), PICKED(i) + LIFTED, t))];
  const [plane, heap, to] = [paperAt(stage, plan, THROWN(i)), plan.heap[i]!, plan.sorted[i]!];
  const from = [plane.at[0] - plane.size * 0.9, plane.at[1]] as const; // out of its tail
  const [x, y] = [lerp(from[0], heap[0], falls) + Math.sin(falls * 7 + i * 1.7) * 14 * (1 - falls), lerp(from[1], heap[1], falls ** 1.4)];
  const [tumbles, lies] = [1 - ease.out(falls), 2 + i * 1.7];
  return {
    x: lerp(x, to[0], lifted), y: lerp(y, to[1], lifted),
    r: lerp(heap[2] + (1 - falls) * (i % 2 ? 150 : -170), to[2], lifted),
    s: plan.slip * lerp(0.3, 1, ease.out(win(0, 0.35, falls))), o: win(0, 0.08, falls), laid: win(0.5, 1, lifted),
    up: lerp(lerp(heightAt(stage, t), lies, falls ** 1.8), 1.5, lifted) + Math.sin(lifted * Math.PI) * 34,
    tips: [tumbles * (i % 2 ? 210 : -160) + (1 - lifted) * falls * ((i * 37) % 5 - 2), tumbles * ((i * 53) % 90 - 45) + (1 - lifted) * falls * ((i * 29) % 7 - 3)],
    bent: lerp(6 + tumbles * 12, 1.2, lifted) + Math.sin(lifted * Math.PI) * 6,
  };
}

/** What the second job takes: how far the hand of the watch went round, and how many notes are held in memory. */
export function costsAt(stage: Stage, t: number): { readonly o: number; readonly round: number; readonly holds: number } {
  const holds = PICKS.filter((i) => i < stage.notes && t >= PICKED(i) + LIFTED * 0.4).length;
  return { o: win(8.35, 8.7, t) * Number(t < GONE), round: win(PICKED(PICKS[0]!), PICKED(PICKS.at(-1)!) + LIFTED, t), holds };
}
/** Between the sky and the ground the window goes through a cloud: how much of it is there, and how far it has passed, from -1 to 1. */
export function cloudAt(t: number): { readonly o: number; readonly passes: number } {
  const passes = t < (DOWN + GONE) / 2 ? win(DOWN - 0.55, DOWN + 0.55, t) * 2 - 1 : 1 - win(GONE - 0.55, GONE + 0.55, t) * 2;
  return { o: ease.inOut(clamp((1 - Math.abs(passes)) * 1.9)), passes };
}
export const onGround = (t: number): boolean => t >= DOWN && t < GONE;
/** Which words can be read now, or -1 between two of them. */
export const saysAt = (t: number): number => SAYS.findIndex(([from, to]) => t >= from && t < to);
