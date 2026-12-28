/**
 * A small world seen from above and from the side, drawn as SVG. A place is [x, y] on the floor and how high it is:
 * x goes to the lower right of the picture, y to the lower left. What moves has a Track.
 */
import { COS, FLAT, seen, SIN, type At } from './floor.ts';
import { flight, PLANE, type Post } from './plane.ts';
import { Track, type Numbers } from './track.ts';

export { seen, under, type At } from './floor.ts';

const n = (value: number) => String(Math.round(value * 100) / 100);
const MARKS: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
export const safe = (text: string) => text.replace(/[&<>"]/g, (mark) => MARKS[mark]!);
const put = (at: At, inner: string) => { const [x, y] = seen(at); return `<g transform="translate(${n(x)} ${n(y)})">${inner}</g>`; };

/** The place [x, y] of a drawing that lies `up` above the floor, as the numbers of a path. */
const corner = (up: number) => (x: number, y: number) => seen([x, y, up]).map(n).join(' ');
/** A round corner of it: a circle that lies on the floor is an ellipse in the picture. `turns` is 1 with the clock. */
const around = (radius: number, turns: 0 | 1) => `A${n(radius * Math.SQRT2 * COS)} ${n(radius * Math.SQRT2 * SIN)} 0 0 ${turns} `;

const sized = (letters: number) => (letters === 1 ? '' : ` scale(${letters})`);

/** A drawing that lies flat at a place, which is its [0, 0]. */
export const flat = (at: At, inner: string): string => put(at, `<g transform="${FLAT}">${inner}</g>`);

/** The colours of one picture: the light on the floor and the dark around it, and the three sides of a block. */
export interface World { readonly near: string; readonly far: string; readonly top: string; readonly left: string; readonly right: string; readonly edge: string }

/** The colours as a style attribute. */
export const colours = (world: World): string => Object.entries(world).map(([role, colour]) => `--${role}:${colour}`).join(';');

/** The ground never moves, so the page has it as a layer of its own. */
type Layer = 'ground' | 'floor' | 'stands' | 'air';
/** The place a drawing needs in the picture: left, top, right, bottom. */
type Bounds = readonly [number, number, number, number];
export type Moves = (track: Track) => string;

/** What a block can have besides its place and its name. */
interface More { readonly w?: number; readonly d?: number; readonly h?: number; readonly kind?: string; readonly back?: number; readonly over?: number; readonly world?: World; readonly letters?: number }

export class Block {
  readonly at: At;
  readonly name: string;
  /** When it is at work, and how it is lit then. */
  readonly works: (readonly [from: number, to: number])[] = [];
  /** From when on it is found: somebody who walks back came to it. */
  found?: number;
  readonly w: number;
  readonly d: number;
  readonly h: number;
  /** Moves the whole block. Without one, a block rises a little while it is at work. */
  moves?: Track;
  /** How its shadow moves, when it does not go with the block: a block that comes from above has its shadow on the floor. */
  shadow?: Track;
  readonly kind: string;
  /** How far behind its middle the name lies, so that the plane does not land on it. */
  readonly back: number;
  /** When the run left a footprint on it, and in which direction it was going. */
  readonly prints: (readonly [at: number, ux: number, uy: number])[] = [];
  /** From when to when a bar on it fills up. */
  bar?: readonly [from: number, to: number];

  /** Is drawn over blocks that are nearer to the eye, because it stands on them. */
  readonly over: number;
  /** Its own colours, when it does not have those of the picture. */
  readonly world: World | undefined;
  /** How much larger than usual its name is written. */
  readonly letters: number;

  constructor(at: At, name: string, { w = 92, d = 56, h = 13, kind = '', back = 14, over = 0, world, letters = 1 }: More = {}) {
    [this.at, this.name, this.w, this.d, this.h, this.kind, this.back, this.over, this.world, this.letters] = [at, name, w, d, h, kind, back, over, world, letters];
  }

  /** How high its top is. */
  get top() { return (this.at[2] ?? 0) + this.h; }

  holds([x, y]: At): boolean {
    return Math.abs(x - this.at[0]) < this.w / 2 && Math.abs(y - this.at[1]) < this.d / 2;
  }

  /**
   * Its outline, `up` above the floor. The path has its places in the picture, and no transform: a browser has work with
   * each transform of a page in every frame, also with those far from the window.
   */
  #face(kind: string, up: number): string {
    const [x, y, r] = [this.w / 2, this.d / 2, this.#round];
    const [p, turn] = [corner(up), around(r, 1)];
    return `<path class="${kind}" d="M${p(r - x, -y)}L${p(x - r, -y)}${turn}${p(x, r - y)}L${p(x, y - r)}${turn}${p(x - r, y)}L${p(r - x, y)}${turn}${p(-x, y - r)}L${p(-x, r - y)}${turn}${p(r - x, -y)}Z"/>`;
  }
  /** All that is seen below its top. */
  #sides(): string {
    const [x, y, r, h] = [this.w / 2, this.d / 2, this.#round, this.h];
    // how far its outermost point at the left and at the right is from the corner
    const out = r - r * Math.SQRT1_2;
    const [p, above, turn] = [corner(0), corner(h), around(r, 0)];
    return `<path class="left" d="M${p(out - x, y - out)}${turn}${p(r - x, y)}L${p(x - r, y)}${turn}${p(x, y - r)}L${p(x, r - y)}${turn}${p(x - out, out - y)}v${n(-h)}L${above(out - x, y - out)}Z"/>`
      + `<path class="right" d="M${p(x, y - r)}L${p(x, r - y)}v${n(-h)}L${above(x, y - r)}Z"/>`;
  }
  get #round() { return Math.min(11, this.d / 5, this.w / 5); }

  shade(follow: Moves): string {
    const track = this.shadow ?? this.moves;
    return track ? `<g ${follow(track)}>${this.#face('shade', -7)}</g>` : this.#face('shade', -7);
  }

  /** Comes down to its place from `lift` above it. */
  drops(from: number, long: number, lift: number): Track {
    this.shadow = new Track({ o: 0, s: 0.6 }).to(from, long, { o: 1, s: 1 });
    this.moves = new Track({ o: 0, y: -lift }).to(from, long, { o: 1, y: 0 });
    return this.moves;
  }

  bounds(): Bounds {
    const [x, y, z] = [this.w / 2, this.d / 2, this.at[2] ?? 0];
    const corners = [[-x, y, z - 7], [x, y, z - 7], [x, -y, this.top + 4], [-x, -y, this.top + 4]].map(([dx, dy, up]) => seen([this.at[0] + dx!, this.at[1] + dy!, up]));
    return [corners[0]![0], corners[3]![1], corners[2]![0], corners[1]![1]];
  }

  draw(follow: Moves): string {
    const { w, d, h, name, works, letters } = this;
    const words = (kind: string) => (name ? `<text class="${kind}" transform="translate(0 ${n(-h)}) ${FLAT}${sized(letters)}" y="${n(4.5 - this.back / letters)}">${safe(name)}</text>` : '');
    let body = this.#sides() + this.#face('top', h) + words('name');
    const [lit, rises] = [new Track({ o: 0 }), new Track()];
    const inOrder = [...works].sort((a, b) => a[0] - b[0]);
    inOrder.forEach(([from, to], i) => {
      const rests = Math.min(0.4, (inOrder[i + 1]?.[0] ?? Infinity) - to);
      lit.to(from, 0.18, { o: 1 }, 'out').to(to, rests, { o: 0 });
      rises.to(from, 0.18, { y: -4 }, 'out').to(to, rests, { y: 0 });
    });
    if (works.length) body += `<g ${follow(lit)}>${this.#face('lit', h)}${words('name dark')}</g>`;
    if (this.bar) {
      const [from, to] = this.bar;
      const track = new Track({ sx: 0 }).to(from, to - from, { sx: 1 }, 'even').to(to + 1.6, 0.4, { o: 0 });
      body += `<g transform="translate(0 ${n(-h)}) ${FLAT} translate(${n(9 - w / 2)} ${n(d / 2 - 13)})"><rect class="rail" width="${n(w - 18)}" height="5" rx="2.5"/><rect class="fill" width="${n(w - 18)}" height="5" rx="2.5" ${follow(track)}/></g>`;
    }
    // side by side, in the order in which they were left
    [...this.prints].sort((a, b) => a[0] - b[0]).forEach(([at, ux, uy], i, all) => {
      const place = corner(h)((i - (all.length - 1) / 2) * 20, this.bar ? 0 : 8);
      body += `<path class="foot" d="M${place}${foot(1, ux, uy)}" ${follow(new Track({ o: 0 }).to(at, 0.3, { o: 1 }))}/>`;
    });
    if (this.found !== undefined) body += `<g class="found" ${follow(new Track({ o: 0 }).to(this.found, 0.25, { o: 1 }, 'out'))}>${this.#face('lit', h)}${words('name dark')}</g>`;
    const moves = this.moves ?? (works.length ? rises : undefined);
    return `<g class="block ${this.kind}"${this.world ? ` style="${colours(this.world)}"` : ''}>${moves ? `<g ${follow(moves)}>${body}</g>` : body}</g>`;
  }
}

/** A point of a way: a place or a block, and how long to stay there. */
export interface Stay { readonly on: At | Block; readonly for: number }
export const stay = (on: At | Block, long: number): Stay => ({ on, for: long });
type Point = At | Block | Stay;
/** How long a dash of the flight line is, and the gap after it. */
const DASH = 7;
const MARGIN = 11;

export interface Picture {
  readonly size: readonly [number, number];
  readonly seconds: number;
  readonly world: World;
  /** How much smaller than drawn it is, so that all of it fits. */
  readonly scale: number;
  /** The floor and the ways on it. */
  readonly ground: string;
  /** Where a place of the world is in it. */
  readonly place: (at: At) => readonly [number, number];
  /** All the rest, as it is at one moment. `first` is the number of its first moving thing in the page. */
  at(t: number, first?: number): string;
  /** What moves, for the browser. The n-th entry belongs to `data-m="n"`, counted from `first`. */
  readonly frames: readonly (readonly Numbers[])[];
}

/** A drawing with all that moves in it. It lasts at least `long` seconds, or as long as what happens in it and a rest. */
function moving(draw: (follow: Moves) => string, rest: number, long: number): Pick<Picture, 'seconds' | 'at' | 'frames'> {
  const tracks: Track[] = [];
  const drawn = draw((track) => `§${tracks.push(track) - 1}§`);
  // a round number, so that no moment lies after it when the moments are rounded to ms
  const seconds = Math.ceil(Math.max(long, Math.max(...tracks.map(({ end }) => end)) + rest) * 10 - 1e-6) / 10;
  return {
    seconds,
    at: (t, first = 0) => drawn.replace(/§(\d+)§/g, (_, i) => `data-m="${first + Number(i)}" style="${tracks[Number(i)]!.style(t, 'drawing')}"`),
    frames: tracks.map((track) => track.numbers(seconds)),
  };
}
/** The ground has nothing that moves. */
const still: Moves = () => { throw new Error('Something moves on the ground.'); };

/** A flat drawing that moves: a picture without a floor. */
export const drawing = (world: World, size: readonly [number, number], long: number, draw: (follow: Moves) => string): Picture => ({ size, world, scale: 1, ground: '', place: ([x, y]) => [x, y], ...moving(draw, 0, long) });

export class Scene {
  readonly world: World;
  /** A picture that has no size is as large as what is in it. */
  readonly size: readonly [number, number] | null;
  /** How much larger than usual its names and signs are written, for a picture that becomes small on a phone. */
  readonly letters: number;
  readonly #parts: { layer: Layer; depth: number; draw: (follow: Moves) => string }[] = [];
  readonly #blocks: Block[] = [];
  readonly #needs: Bounds[] = [];

  constructor(world: World, size: readonly [number, number] | null = [400, 280], { letters = 1 }: { letters?: number } = {}) {
    [this.world, this.size, this.letters] = [world, size, letters];
  }

  add(layer: Layer, [x, y]: At, draw: (follow: Moves) => string, depth = 0): void {
    this.#parts.push({ layer, depth: x + y + depth, draw });
  }

  /** Ways over the floor. */
  way(lines: readonly (readonly At[])[], kind = 'way', track?: Track): void {
    const d = lines.flatMap((points) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)} ${n(y)}`)).join('');
    this.add(track ? 'floor' : 'ground', [0, 0], (follow) => `<path class="${kind}" d="${d}" transform="${FLAT}"${track ? ` pathLength="1" ${follow(track)}` : ''}/>`, -1000);
  }

  block(at: At, name: string, more?: More): Block {
    const block = new Block(at, name, { letters: this.letters, ...more });
    this.#blocks.push(block);
    this.add('floor', at, (follow) => put([at[0], at[1]], block.shade(follow)), -500);
    this.add('stands', at, (follow) => put(at, block.draw(follow)), block.over);
    return block;
  }

  /** Keeps room for a block that is not there, so that pictures side by side have everything at the same place. */
  room(at: At, more: More): void {
    this.#needs.push(new Block(at, '', more).bounds());
  }

  /** Something drawn upright at a place, which is its [0, 0]. */
  thing(at: At, svg: string | ((follow: Moves) => string), track?: Track, layer: Layer = 'air', depth = 0): void {
    this.add(layer, at, (follow) => {
      const inner = typeof svg === 'string' ? svg : svg(follow);
      return put(at, track ? `<g ${follow(track)}>${inner}</g>` : inner);
    }, depth);
  }

  /** A sign that pops up at the back of a block, or above a place, and goes again. */
  sign(on: At | Block, text: string, from: number, to: number, kind = 'paper', travels?: Track): void {
    const at: At = on instanceof Block ? [on.at[0] - on.w * 0.26, on.at[1] - on.d * 0.26, on.top] : on;
    const { letters } = this;
    const wide = text.length * 7.3 + 18;
    const [x, y] = seen(at);
    this.#needs.push([x - (wide / 2) * letters, y - 42 * letters, x + (wide / 2) * letters, y]);
    const track = new Track({ o: 0, y: 14, s: 0.6 }).to(from, 0.36, { o: 1, y: 0, s: 1 }, 'back').to(to, 0.22, { o: 0, y: -7 }, 'in');
    const sign = `<g class="sign ${kind}"${letters === 1 ? '' : ` transform="${sized(letters).trim()}"`}><path d="M0 0V-20"/><rect x="${n(-wide / 2)}" y="-42" width="${n(wide)}" height="23" rx="6"/><text y="-26.3">${safe(text)}</text></g>`;
    this.add('air', at, (follow) => put(at, travels ? `<g ${follow(travels)}><g ${follow(track)}>${sign}</g></g>` : `<g ${follow(track)}>${sign}</g>`));
  }

  /**
   * The run goes along a way as a paper plane. It lands on each block where it stays, the block is lit while it is there,
   * and it leaves a footprint behind. It still `stands` on the last one for so long when its work is done. The answer is the
   * moment it comes to each point.
   */
  walk(points: readonly Point[], from: number, { speed = 150, fades = 1.6, kind = '', stands = 0 }: { speed?: number; fades?: number; kind?: string; stands?: number } = {}): number[] {
    const way = points.map((point) => {
      const { on, for: long } = 'on' in point ? point : { on: point, for: 0 };
      return { at: on instanceof Block ? on.at : on, on: on instanceof Block ? on : undefined, long };
    });
    const height = (at: At) => Math.max(0, ...this.#blocks.filter((block) => block.kind !== 'lid' && block.holds(at)).map(({ top }) => top));
    const posts: Post[] = [{ at: way[0]!.at, comes: from, leaves: from + way[0]!.long, top: height(way[0]!.at) }];
    let next = DASH;
    way.slice(1).forEach(({ at: [bx, by], on, long: rest }, i) => {
      const { at: [ax, ay], leaves: t } = posts[i]!;
      const long = Math.hypot(bx - ax, by - ay);
      const [ux, uy] = [(bx - ax) / long, (by - ay) / long];
      // the line of its flight lies on the floor, and is gone after a while
      for (; next <= long; next += 2 * DASH) {
        const [x, y] = [ax + ux * next, ay + uy * next];
        if (height([x, y])) continue;
        const track = new Track({ o: 0 }).to(t + next / speed, 0.08, { o: 1 }, 'out').to(t + next / speed + fades, 0.6, { o: 0 });
        this.add('floor', [x, y], (follow) => `<path class="trail ${kind}" d="M${seen([x, y]).map(n).join(' ')}l${seen([ux * DASH, uy * DASH]).map(n).join(' ')}" ${follow(track)}/>`);
      }
      next -= long;
      const comes = t + long / speed;
      const leaves = comes + rest;
      if (on && rest) {
        on.works.push([comes - 0.12, leaves]);
        on.prints.push([leaves, ux, uy]);
      }
      posts.push({ at: [bx, by], comes, leaves: i === way.length - 2 ? leaves + stands : leaves, top: height([bx, by]) });
    });
    const { over, lift, shade, nose } = flight(posts);
    const turned = (follow: Moves, what: string) => `<g transform="${FLAT}"><use href="#${what}" class="${what}" ${follow(nose)}/></g>`;
    // under the signs, and over all that stands
    this.add('air', [0, 0], (follow) => `<g ${follow(over)}><g ${follow(shade)}>${turned(follow, 'plane-shade')}</g><g ${follow(lift)}>${turned(follow, 'plane')}</g></g>`, -5000);
    return posts.map(({ comes }) => comes);
  }

  /**
   * Somebody goes back over the way on foot, from block to block. The feet stay, and each block is found from then on. The
   * answer is the moment of each point.
   */
  back(points: readonly (At | Block)[], from: number, { speed = 110, rests = 0.5 }: { speed?: number; rests?: number } = {}): number[] {
    const STEP = 21;
    let [t, side] = [from, 1 as 1 | -1];
    return points.map((point, i) => {
      const [on, before] = [point, points[i - 1]].map((one) => (one instanceof Block ? one : undefined));
      const [to, last] = [point, points[i - 1] ?? point].map((one) => (one instanceof Block ? one.at : one));
      const long = Math.hypot(to![0] - last![0], to![1] - last![1]);
      const [ux, uy] = [(to![0] - last![0]) / (long || 1), (to![1] - last![1]) / (long || 1)];
      for (let gone = STEP / 2; gone < long; gone += STEP) {
        const at: At = [last![0] + ux * gone, last![1] + uy * gone];
        if (this.#blocks.some((block) => block.holds(at))) continue;
        const [x, y, now] = [at[0] + uy * 6 * side, at[1] - ux * 6 * side, t + gone / speed];
        const path = foot(side, ux, uy);
        this.add('floor', [x, y], (follow) => `<path class="foot found" d="M${seen([x, y]).map(n).join(' ')}${path}" ${follow(new Track({ o: 0 }).to(now, 0.12, { o: 1 }))}/>`);
        side = side === 1 ? -1 : 1;
      }
      t += long / speed;
      if (on) on.found = t - (before ? 0.15 : 0);
      const comes = t;
      if (on) t += rests;
      return comes;
    });
  }

  /** Keeps room for something flat that stands in front of the world: its left, top, right and bottom in the picture. */
  keeps(...bounds: Bounds): void {
    this.#needs.push(bounds);
  }

  /** The finished picture, at least `long` seconds, or as long as what happens in it and a short rest. All blocks and signs are inside it. */
  done(rest = 0.5, long = 0): Picture {
    const { world } = this;
    const needs = [...this.#blocks.map((block) => block.bounds()), ...this.#needs];
    const [left, top, right, bottom] = [0, 1, 2, 3].map((i) => (i < 2 ? Math.min : Math.max)(...needs.map((one) => one[i]!))) as unknown as Bounds;
    const size = this.size ?? [Math.ceil(right - left + 2 * MARGIN), Math.ceil(bottom - top + 2 * MARGIN)] as const;
    const [w, h] = size;
    const scale = Math.min(1, (w - 2 * MARGIN) / (right - left), (h - 2 * MARGIN) / (bottom - top));
    const middle = [w / 2 - ((left + right) / 2) * scale, h / 2 - ((top + bottom) / 2) * scale] as const;

    const parts = (name: Layer) => this.#parts.filter((part) => part.layer === name).sort((a, b) => a.depth - b.depth);
    const place = (inner: string) => `<g transform="translate(${middle.map(n).join(' ')}) scale(${n(scale)})">${inner}</g>`;
    const ground = place(parts('ground').map(({ draw }) => draw(still)).join(''));
    return {
      size, world, scale, ground,
      place: (at) => { const [x, y] = seen(at); return [middle[0] + x * scale, middle[1] + y * scale]; },
      ...moving((follow) => place(['floor', 'stands', 'air'].flatMap((name) => parts(name as Layer)).map(({ draw }) => draw(follow)).join('')), rest, long),
    };
  }
}

/** A footprint with its toes up, from the same curves as the footprints of the films: the points of its sole, and its toes with how large they are. */
const SOLE = [[-0.02, -0.5], [-0.2, -0.5], [-0.2, -0.28], [-0.17, -0.12], [-0.14, 0.02], [-0.27, 0.06], [-0.25, 0.18], [-0.22, 0.34], [0.13, 0.38], [0.21, 0.27], [0.29, 0.16], [0.19, 0.02], [0.13, -0.1], [0.1, -0.22], [0.18, -0.5], [-0.02, -0.5]] as const;
const TOES = [[0.16, 0.45, 0.085], [0.02, 0.5, 0.06], [-0.095, 0.48, 0.052], [-0.19, 0.43, 0.046], [-0.268, 0.36, 0.04]] as const;
/**
 * The footprint of somebody who goes to [ux, uy], as a path from its middle. It has no transform, like the sides of a
 * block. All of it is in steps from the last point, so two of them have the same text and pack well.
 */
function foot(side: 1 | -1, ux: number, uy: number): string {
  const size = 19;
  const place = ([x, y]: readonly [number, number, ...number[]]) => seen([(y * ux - x * side * uy) * size, (y * uy + x * side * ux) * size]);
  const tight = (numbers: readonly number[]) => numbers.map((value) => String(value).replace(/^(-?)0\./, '$1.')).join(' ').replaceAll(' -', '-');
  let last = [0, 0];
  /** The steps from the last point to each of these, and then on from the last of them. */
  const steps = (points: readonly (readonly [number, number])[]) => {
    const all = points.map((point) => point.map((value, i) => Math.round((value - last[i]!) * 10) / 10));
    last = last.map((value, i) => value + all.at(-1)![i]!);
    return tight(all.flat());
  };
  const [start, ...curves] = SOLE.map(place);
  let path = `m${steps([start!])}`;
  for (let i = 0; i < curves.length; i += 3) path += `c${steps(curves.slice(i, i + 3))}`;
  for (const toe of TOES) {
    const [x, y] = place(toe);
    const [wide, high] = [COS, SIN].map((part) => Math.round(toe[2] * size * 1.15 * Math.SQRT2 * part * 10) / 10);
    // from its lowest point all around to a point just beside it
    path += `m${steps([[x - 0.05, y + high!]])}a${tight([wide!, high!, 0, 1, 1, 0.1, 0])}z`;
  }
  return path;
}
/** What all pictures of a page share. The page has it once. */
export const SHARED = `${PLANE}<linearGradient id="dusk" gradientUnits="userSpaceOnUse" x1="0" y1="74" x2="0" y2="117"><stop offset="0" stop-color="#0b1238"/><stop offset="1" stop-color="#0b1238" stop-opacity="0"/></linearGradient>`;
