/**
 * A small world seen from above and from the side, drawn as SVG. A place is [x, y] on the floor and how high it is:
 * x goes to the lower right of the picture, y to the lower left. What moves has a Track.
 */
import { Track, type Numbers } from './track.ts';

const [COS, SIN] = [Math.sqrt(3) / 2, 0.5];
export type At = readonly [x: number, y: number, z?: number];
/** Where a place of the world is in the picture. */
export const seen = ([x, y, z = 0]: At): readonly [number, number] => [(x - y) * COS, (x + y) * SIN - z];
/** The place on the floor that is at this point of the picture. */
export const under = (x: number, y: number): At => [(x / COS + y / SIN) / 2, (y / SIN - x / COS) / 2];
/** Lays a drawing flat on the floor. */
const FLAT = `matrix(${COS.toFixed(4)} ${SIN} ${(-COS).toFixed(4)} ${SIN} 0 0)`;

const n = (value: number) => String(Math.round(value * 100) / 100);
const MARKS: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
export const safe = (text: string) => text.replace(/[&<>"]/g, (mark) => MARKS[mark]!);
const put = (at: At, inner: string) => { const [x, y] = seen(at); return `<g transform="translate(${n(x)} ${n(y)})">${inner}</g>`; };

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
  readonly w: number;
  readonly d: number;
  readonly h: number;
  /** Moves the whole block. Without one, a block rises a little while it is at work. */
  moves?: Track;
  /** How its shadow moves, when it does not go with the block: a block that comes from above has its shadow on the floor. */
  shadow?: Track;
  readonly kind: string;
  /** How far behind its middle the name lies, so that the footprints do not step on it. */
  readonly back: number;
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

  #face(kind: string, up: number): string {
    const { w, d } = this;
    return `<rect class="${kind}" x="${n(-w / 2)}" y="${n(-d / 2)}" width="${n(w)}" height="${n(d)}" rx="${n(this.#round)}" transform="translate(0 ${n(-up)}) ${FLAT}"/>`;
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
    const { w, d, h, name, works } = this;
    const [x, y, r] = [w / 2, d / 2, this.#round];
    const wall = (kind: string, a: At, b: At) => {
      const [[ax, ay], [bx, by]] = [seen(a), seen(b)];
      return `<path class="${kind}" d="M${n(ax)} ${n(ay)}L${n(bx)} ${n(by)}v${n(-h)}L${n(ax)} ${n(ay - h)}Z"/>`;
    };
    const { letters } = this;
    const words = (kind: string) => (name ? `<text class="${kind}" transform="translate(0 ${n(-h)}) ${FLAT}${sized(letters)}" y="${n(4.5 - this.back / letters)}">${safe(name)}</text>` : '');
    let body = '';
    for (let up = 0; up < h; up += 2) body += this.#face('side', up);
    body += wall('left', [r - x, y], [x - r, y]) + wall('right', [x, y - r], [x, r - y]) + this.#face('top', h) + words('name');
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
      body += `<g transform="translate(0 ${n(-h)}) ${FLAT} translate(${n(9 - x)} ${n(y - 13)})"><rect class="rail" width="${n(w - 18)}" height="5" rx="2.5"/><rect class="fill" width="${n(w - 18)}" height="5" rx="2.5" ${follow(track)}/></g>`;
    }
    const moves = this.moves ?? (works.length ? rises : undefined);
    return `<g class="block ${this.kind}"${this.world ? ` style="${colours(this.world)}"` : ''}>${moves ? `<g ${follow(moves)}>${body}</g>` : body}</g>`;
  }
}

/** A point of a way: a place or a block, and how long to stay there. */
export interface Stay { readonly on: At | Block; readonly for: number }
export const stay = (on: At | Block, long: number): Stay => ({ on, for: long });
type Point = At | Block | Stay;
const [STEP, SIDE] = [16.5, 5.2];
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
    at: (t, first = 0) => drawn.replace(/§(\d+)§/g, (_, i) => `data-m="${first + Number(i)}" style="${tracks[Number(i)]!.style(t)}"`),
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
   * Somebody walks along a way and leaves footprints, on the floor and over the blocks. Each block is lit while they
   * are on it. The answer is the moment they come to each point.
   */
  walk(points: readonly Point[], from: number, { speed = 150, fades = 1.6, kind = 'foot', stride = STEP }: { speed?: number; fades?: number; kind?: string; stride?: number } = {}): number[] {
    const way = points.map((point) => {
      const { on, for: long } = 'on' in point ? point : { on: point, for: 0 };
      return { at: on instanceof Block ? on.at : on, on: on instanceof Block ? on : undefined, long };
    });
    const height = (at: At) => Math.max(0, ...this.#blocks.filter((block) => block.kind !== 'lid' && block.holds(at)).map(({ top }) => top));
    const reached = [from];
    const whole = way.slice(1).reduce((sum, { at: [x, y] }, i) => sum + Math.hypot(x - way[i]!.at[0], y - way[i]!.at[1]) / speed, 0);
    const light = new Track({ o: 0, x: seen(way[0]!.at)[0], y: seen(way[0]!.at)[1] }).to(from, Math.min(0.2, whole), { o: 1 });
    let [t, next, count] = [from + way[0]!.long, stride / 2, 0];
    for (let i = 1; i < way.length; i += 1) {
      const [{ at: [ax, ay] }, { at: [bx, by], on, long: rest }] = [way[i - 1]!, way[i]!];
      const long = Math.hypot(bx - ax, by - ay);
      const [ux, uy] = [(bx - ax) / long, (by - ay) / long];
      const turn = (Math.atan2(uy, ux) * 180) / Math.PI + 90;
      for (; next <= long; next += stride) {
        const across = count % 2 ? SIDE : -SIDE;
        const [x, y] = [ax + ux * next - uy * across, ay + uy * next + ux * across];
        const [z, when, side] = [height([x, y]), t + next / speed, count % 2 ? 'r' : 'l'];
        const track = new Track({ o: 0 }).to(when, 0.08, { o: 1 }, 'out').to(when + fades, 0.6, { o: 0 });
        const [sx, sy] = seen([x, y, z]);
        this.add(z ? 'stands' : 'floor', [x, y], (follow) => `<g transform="translate(${n(sx)} ${n(sy)}) ${FLAT} rotate(${n(turn)})"><use class="${kind}" href="#foot-${side}" ${follow(track)}/></g>`, z ? 90 + z : 0);
        count += 1;
      }
      next -= long;
      const there = t + long / speed;
      const [lx, ly] = seen([bx, by]);
      light.to(t, there - t, { x: lx, y: ly }, 'even');
      reached.push(there);
      t = there + rest;
      if (on && rest) on.works.push([there - 0.12, t]);
    }
    light.to(t, 0.3, { o: 0 });
    this.add('floor', [0, 0], (follow) => `<ellipse class="light" rx="58" ry="34" ${follow(light)}/>`, -600);
    return reached;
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
    const ground = `<rect class="lines" x="${-w}" y="${-w}" width="${2 * w}" height="${2 * w}" transform="translate(${n(w / 2)} ${n(h / 2)}) ${FLAT} scale(1.4)"/>${place(parts('ground').map(({ draw }) => draw(still)).join(''))}`;
    return {
      size, world, scale, ground,
      place: (at) => { const [x, y] = seen(at); return [middle[0] + x * scale, middle[1] + y * scale]; },
      ...moving((follow) => place(['floor', 'stands', 'air'].flatMap((name) => parts(name as Layer)).map(({ draw }) => draw(follow)).join('')), rest, long),
    };
  }
}

/** One footprint with its toes up, from the same curves as the footprints of the films. */
const foot = (side: 1 | -1) => {
  const k = 14;
  const p = (x: number, y: number) => `${n(x * side * k)} ${n(-y * k)}`;
  const toes = ([[0.16, 0.45, 0.085], [0.02, 0.5, 0.06], [-0.095, 0.48, 0.052], [-0.19, 0.43, 0.046], [-0.268, 0.36, 0.04]] as const).map(([x, y, r]) => {
    const [cx, cy, q] = [x * side * k, -y * k, r * k * 1.15];
    return `M${n(cx - q)} ${n(cy)}a${n(q)} ${n(q)} 0 1 0 ${n(2 * q)} 0a${n(q)} ${n(q)} 0 1 0 ${n(-2 * q)} 0`;
  }).join('');
  return `M${p(-0.02, -0.5)}C${p(-0.2, -0.5)} ${p(-0.2, -0.28)} ${p(-0.17, -0.12)}C${p(-0.14, 0.02)} ${p(-0.27, 0.06)} ${p(-0.25, 0.18)}C${p(-0.22, 0.34)} ${p(0.13, 0.38)} ${p(0.21, 0.27)}C${p(0.29, 0.16)} ${p(0.19, 0.02)} ${p(0.13, -0.1)}C${p(0.1, -0.22)} ${p(0.18, -0.5)} ${p(-0.02, -0.5)}Z${toes}`;
};
/** What all pictures of a page share. The page has it once. */
export const SHARED = `<symbol id="foot-l" overflow="visible"><path d="${foot(1)}"/></symbol><symbol id="foot-r" overflow="visible"><path d="${foot(-1)}"/></symbol><pattern id="lines" width="33" height="33" patternUnits="userSpaceOnUse"><path d="M0 0H33M0 0V33" fill="none" stroke="#fff" stroke-opacity=".08"/></pattern><radialGradient id="light"><stop offset="0" stop-color="#ffc83a" stop-opacity=".55"/><stop offset="1" stop-color="#ffc83a" stop-opacity="0"/></radialGradient>`;
