/**
 * The plan of the flow as a sheet of yellow paper, and all its ways to become a paper plane. The folds are those of a
 * real one: twice the corners, once along the middle, and then the wings. Pure numbers, for the page and for the build.
 */
import { clamp, ease, lerp, win } from '../film/math.ts';

type Place = readonly [across: number, along: number];
type Point = readonly [number, number, number];

/** Half as wide as the sheet is 1, so it is this long. The nose is at 0. */
export const LONG = 2 * Math.SQRT2;
/** The second fold of the corners goes so far down along for each step across. */
export const STEEP = 1 + Math.SQRT2;
/** Half of the paper up to here hangs below the wings. */
export const KEEL = 0.27;

/** What is printed on the sheet: the shapes of the flowchart, from the tail to the nose, and the lines between them. */
export interface Print { readonly fill: string; readonly outline: readonly Place[] }
const [GREEN, ORANGE, BLUE, INK] = ['#7ddfa9', '#ffb066', '#8fbcf8', '#2b1c12'];
const shape = (fill: string, across: number, back: number, wide: number, high: number, unit: readonly Place[]): Print => ({ fill, outline: unit.map(([y, x]) => [across + y * high, LONG - back - x * wide]) });
const BOX: readonly Place[] = [[-1, -1], [-1, 1], [1, 1], [1, -1]];
const SIX: readonly Place[] = [[0, -1], [-1, -0.62], [-1, 0.62], [0, 1], [1, 0.62], [1, -0.62]];
const OVAL: readonly Place[] = Array.from({ length: 20 }, (_, i) => {
  const [y, x] = [Math.sin((i / 20) * 2 * Math.PI), Math.cos((i / 20) * 2 * Math.PI)];
  return [y, Math.sign(x) * 0.55 + x * 0.45];
});
const line = ([a, b]: Place, [c, d]: Place): Print => {
  const long = Math.hypot(c - a, d - b);
  const [y, x] = [((d - b) / long) * 0.018, ((c - a) / long) * 0.018];
  return { fill: INK, outline: [[a - y, LONG - b - x], [c - y, LONG - d - x], [c + y, LONG - d + x], [a + y, LONG - b + x]] };
};
export const PRINT: readonly Print[] = [
  line([-0.58, 0.6], [-0.58, 0.85]), line([-0.5, 1.2], [-0.12, 1.59]), line([-0.06, 1.89], [-0.36, 2.1]), line([0.06, 1.89], [0.36, 2.1]),
  shape(GREEN, -0.58, 0.38, 0.25, 0.15, OVAL),
  shape(ORANGE, -0.58, 1.07, 0.23, 0.16, BOX),
  shape(BLUE, 0, 1.75, 0.29, 0.19, SIX), // so far to the nose that the folded corners hide all of it
  shape(ORANGE, -0.44, 2.32, 0.23, 0.15, BOX),
  shape(ORANGE, 0.44, 2.32, 0.23, 0.15, BOX),
];
/** The names of these shapes. */
export const NAMES = ['Start', 'Set tier', 'Pick shipping', 'Express', 'Standard'] as const;

/** The part of a shape that lies inside another one. Both have only corners that point outwards. */
function inside(subject: readonly Place[], frame: readonly Place[]): Place[] {
  const middle = frame.reduce(([x, y], [a, b]) => [x + a / frame.length, y + b / frame.length] as const, [0, 0] as Place);
  return frame.reduce<Place[]>((rest, from, i) => {
    const to = frame[(i + 1) % frame.length]!;
    const side = ([x, y]: Place) => (to[0] - from[0]) * (y - from[1]) - (to[1] - from[1]) * (x - from[0]);
    const good = Math.sign(side(middle));
    return rest.flatMap((now, n) => {
      const before = rest.at(n - 1)!;
      const [a, b] = [side(before) * good, side(now) * good];
      const cut: Place = [lerp(before[0], now[0], a / (a - b || 1)), lerp(before[1], now[1], a / (a - b || 1))];
      return b >= 0 ? (a < 0 ? [cut, now] : [now]) : a >= 0 ? [cut] : [];
    });
  }, [...subject]);
}

/** How the plane is held: all in degrees. `tip` 0 looks straight at the sheet, and 90 sees only its edge. */
export interface Pose {
  /** 0 is the flat sheet, 1 the finished plane. */
  readonly fold: number;
  readonly at: readonly [x: number, y: number];
  /** Half of the width of the sheet in the picture. */
  readonly size: number;
  readonly tip: number;
  readonly turn: number;
  readonly bank: number;
  readonly spin: number;
}
/** One stroke or area in the picture. Without a `line` it is an area. */
export interface Mark { readonly d: string; readonly colour: string; readonly line?: number }

const rad = (degrees: number) => (degrees * Math.PI) / 180;
const spun = (a: number, b: number, degrees: number): readonly [number, number] => { const [c, s] = [Math.cos(rad(degrees)), Math.sin(rad(degrees))]; return [a * c - b * s, a * s + b * c]; };
/** Folds a place around the line from the nose that goes `steep` along for each step across. */
function over([across, along]: Place, steep: number, degrees: number): Point {
  const long = Math.hypot(1, steep);
  const [x, y] = [1 / long, steep / long];
  const on = across * x + along * y;
  const [ax, ay] = [across - on * x, along - on * y];
  const [c, s] = [Math.cos(rad(degrees)), Math.sin(rad(degrees))];
  return [on * x + ax * c, on * y + ay * c, Math.hypot(ax, ay) * s];
}

const mixed = (from: Point, to: Point, u: number) => `rgb(${from.map((n, i) => Math.round(lerp(n, to[i]!, u))).join(' ')})`;
const [DARK, LIGHT, FAINT, BLACK]: readonly Point[] = [[133, 101, 32], [255, 243, 199], [226, 203, 130], [43, 28, 18]];
/** The part of a line that lies inside a shape. */
function within([a, b]: readonly [Place, Place], frame: readonly Place[]): readonly [Place, Place] | undefined {
  const middle = frame.reduce(([x, y], [c, d]) => [x + c / frame.length, y + d / frame.length] as const, [0, 0] as Place);
  let [from, to] = [0, 1];
  frame.forEach((one, i) => {
    const other = frame[(i + 1) % frame.length]!;
    const side = ([x, y]: Place) => (other[0] - one[0]) * (y - one[1]) - (other[1] - one[1]) * (x - one[0]);
    const good = Math.sign(side(middle));
    const [first, last] = [side(a) * good, side(b) * good];
    if (first < 0 && last < 0) to = -1;
    else if (first < 0) from = Math.max(from, first / (first - last));
    else if (last < 0) to = Math.min(to, first / (first - last));
  });
  const on = (u: number): Place => [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];
  return to - from > 1e-6 ? [on(from), on(to)] : undefined;
}
/** Where the sun is, in the picture: to the left, up, and in front. */
const SUN: Point = [-0.36, -0.62, 0.7];
/** The side of a piece on which the plan is printed. */
const UP = 1;

/** A corner of a piece of paper, and what the edge from here to the next corner is: the end of the paper, or one of the folds. */
type Corner = readonly [across: number, along: number, edge: 'end' | 'first' | 'second' | 'middle' | 'wing'];

/** Where a place of the sheet is, and `up` how far above it: each layer of paper lies on the one below. */
type Goes = (place: Place, up?: number) => Point;
interface Piece { readonly corners: readonly Corner[]; readonly goes: Goes; readonly half: 1 | -1; readonly printed: boolean; /** On so many other layers of paper it lies. */ readonly layer: number }
/** How much of each fold is done, and how far the paper is bent at the middle and at the wings, in degrees. */
function bends(fold: number) {
  const [first, second, middle, wings] = [[0.03, 0.28], [0.24, 0.5], [0.48, 0.76], [0.7, 1]].map(([from, to]) => ease.inOut(win(from!, to!, fold))) as [number, number, number, number];
  const keel = lerp(0, 80, middle);
  return { first, second, middle, wings, keel, wing: lerp(keel, 9, wings) };
}
/** All pieces of the sheet as it is folded now, both halves. */
function pieces(fold: number): Piece[] {
  const { first, second, keel, wing } = bends(fold);
  const all: Piece[] = [];
  /** Where a place of the sheet is when both halves are folded. */
  const lies = (out: boolean): Goes => ([across, along], up = 0) => {
    const [low, far, angle] = [Math.min(across, KEEL), Math.max(0, across - KEEL), rad(out ? wing : keel)];
    return [low * Math.cos(rad(keel)) + far * Math.cos(rad(wing)) - up * Math.sin(angle), along, (low - KEEL) * Math.sin(rad(keel)) + far * Math.sin(rad(wing)) + up * Math.cos(angle)];
  };
  const turned = (steep: number, much: number): Goes => (place, up = 0) => { const [x, y, z] = over(place, steep, 180 * much); return [x, y, z + up]; };
  for (const half of [1, -1] as const) {
    const add = (corners: readonly Corner[], goes: Goes, { printed = true, layer = 0 } = {}) => all.push({ corners, goes, half, printed, layer });
    if (second < 1) {
      // still flat in the middle: the sheet, the strip that comes with the second fold, and the corner of the first
      add([[0, 0, 'second'], [1, STEEP, 'end'], [1, LONG, 'end'], [0, LONG, 'middle']], lies(false));
      const [strip, corner] = [turned(STEEP, second), turned(1, first)];
      add([[0, 0, 'first'], [1, 1, 'end'], [1, STEEP, 'second']], strip, { printed: !second, layer: 1 });
      if (second) {
        add([[0, 0, 'second'], [STEEP - 2, 1, 'end'], [0, 1, 'middle']], lies(false), { printed: false, layer: 2 });
        add([[0, 0, 'second'], [STEEP - 2, 1, 'end'], [1, 1, 'first']], strip, { printed: false, layer: 2 });
      } else add([[0, 0, 'end'], [1, 0, 'end'], [1, 1, 'first']], corner, { layer: 2 });
    } else {
      const [cut, end] = [KEEL * STEEP, Math.SQRT2 + KEEL];
      add([[0, 0, 'second'], [KEEL, cut, 'wing'], [KEEL, LONG, 'end'], [0, LONG, 'middle']], lies(false));
      add([[0, 0, 'second'], [KEEL, cut, 'wing'], [KEEL, end, 'end'], [0, Math.SQRT2, 'middle']], lies(false), { printed: false, layer: 1 });
      add([[KEEL, cut, 'second'], [1, STEEP, 'end'], [1, LONG, 'end'], [KEEL, LONG, 'wing']], lies(true));
      add([[KEEL, cut, 'second'], [1, STEEP, 'end'], [KEEL, end, 'wing']], lies(true), { printed: false, layer: 1 });
    }
  }
  return all;
}
/** Turns a place of the plane as it is held: right, down, and towards the reader, where half of the sheet is 1 wide. */
const heldAs = ({ tip, turn, bank, spin }: Pose) => ([side, along, up]: Point): Point => {
  const [y, z] = spun(side, up, bank);
  const [x1, y1] = spun(LONG / 2 - along, y, turn);
  const [y2, z2] = spun(y1, z, tip);
  const [x3, y3] = spun(x1, y2, spin);
  return [x3, y3, z2];
};

/** One piece of the plane in space. Its corners go around it, and `places` says where they are on the sheet: from -1 to 1, and from 0 at the nose to 1. */
export interface Facet { readonly corners: readonly Point[]; readonly places: readonly Place[]; readonly printed: boolean }
/** So thick is the paper beside its half width: enough that one layer never shows through the next. */
const THICK = 0.007;
/** The plane in space, for a picture with light and shadow. Its unit is that of the window, and `at` is the middle. */
export function solid(pose: Pose): Facet[] {
  const held = heldAs(pose);
  return pieces(pose.fold).map(({ corners, goes, half, printed, layer }) => {
    const places = corners.map(([across, along]): Place => [across * half, along / LONG]);
    const points = corners.map(([across, along]) => {
      const [x, y, z] = held((([a, b, c]) => [a * half, b, c] as const)(goes([across, along], layer * THICK)));
      return [pose.at[0] + x * pose.size, pose.at[1] + y * pose.size, z * pose.size] as const;
    });
    // both halves go around in the same direction, so that the printed side is always the front
    return half > 0 ? { corners: points, places, printed } : { corners: points.reverse(), places: places.reverse(), printed };
  });
}

/** The plane as it is held, the furthest piece first. */
export function plane(pose: Pose): Mark[] {
  const { at, size, fold } = pose;
  const { first, second, middle, wings } = bends(fold);
  /** How much of a fold can be seen: on the flat sheet it is only a faint line. */
  const seenAs = { end: 1, first, second, middle, wing: wings } as const;
  const turned = heldAs(pose);
  const held = (point: Point): Point => {
    const [x, y, z] = turned(point);
    const near = 1 / (1 - z * 0.07);
    return [at[0] + x * near * size, at[1] + y * near * size, z];
  };
  const path = (points: readonly Point[], closed = true) => `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}${closed ? 'Z' : ''}`;
  return pieces(fold).map(({ corners, goes, half, printed, layer }) => {
    const frame = corners.map(([across, along]) => [across, along] as const);
    const put = (place: Place) => { const [x, y, z] = goes(place); return held([x * half, y, z]); };
    const points = frame.map(put);
    const [a, b, c] = half > 0 ? [points[0]!, points[1]!, points[2]!] : [points[0]!, points[2]!, points[1]!];
    const [u, v] = [b, c].map((point) => [(point[0] - a[0]) / size, (point[1] - a[1]) / size, point[2] - a[2]] as const) as [Point, Point];
    const normal: Point = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const side = Math.sign(normal[2]) || 1;
    const light = clamp(0.58 + 0.58 * normal.reduce((sum, one, i) => sum + (one / Math.hypot(...normal)) * side * SUN[i]!, 0));
    const colour = mixed(DARK!, LIGHT!, light);
    const marks: Mark[] = [{ d: path(points), colour }, { d: path(points), colour, line: 0.4 }];
    if (printed && side === UP) {
      for (const { fill, outline } of PRINT) {
        const own = outline.map(([across, along]) => [across * half, along] as const);
        const area = inside(own, frame);
        if (area.length < 3) continue;
        marks.push({ d: path(area.map(put)), colour: fill });
        const edges = fill === INK ? [] : own.flatMap((from, i) => within([from, own[(i + 1) % own.length]!], frame) ?? []);
        const d = Array.from({ length: edges.length / 2 }, (_, i) => path([put(edges[2 * i]!), put(edges[2 * i + 1]!)], false)).join('');
        if (d) marks.push({ d, colour: INK, line: 0.6 });
      }
    }
    const strokes = new Map<number, string>();
    corners.forEach(([, , edge], i) => strokes.set(seenAs[edge], (strokes.get(seenAs[edge]) ?? '') + path([points[i]!, points[(i + 1) % points.length]!], false)));
    for (const [strong, d] of [...strokes].sort(([one], [other]) => one - other)) marks.push({ d, colour: mixed(FAINT!, BLACK!, clamp(strong * 4)), line: strong ? 1 : 0.5 });
    return { depth: points.reduce((sum, point) => sum + point[2], 0) / points.length + layer * 1e-3 * side * UP, marks };
  }).sort((a, b) => a.depth - b.depth).flatMap(({ marks }) => marks);
}

/** One mark as the attributes of a path. `ink` is how thick the lines are. */
export const inked = ({ d, colour, line }: Mark, ink: number): Record<'d' | 'fill' | 'stroke' | 'stroke-width', string> => (line
  ? { d, fill: 'none', stroke: colour, 'stroke-width': (ink * line).toFixed(2) }
  : { d, fill: colour, stroke: 'none', 'stroke-width': '0' });
/** The plane as SVG, for the page before anything moves. */
export const drawn = (marks: readonly Mark[], ink: number): string => marks.map((mark) => `<path ${Object.entries(inked(mark, ink)).map(([name, value]) => `${name}="${value}"`).join(' ')}/>`).join('');
