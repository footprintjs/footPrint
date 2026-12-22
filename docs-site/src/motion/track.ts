/**
 * What one thing in a picture does over time. The page gets it as a few numbers, and the player in play.ts sets the
 * looks from them. Pure numbers, so a test can ask for any moment.
 */

/**
 * How a thing looks: how much it can be seen, where it is, how large, how far it is turned, how much of a line is drawn,
 * how far a camera has gone over it (in percent of its width), how much of it is uncovered from the left, and how much
 * of it is written in ink over the pencil (see `.pencil` in features/books.css).
 */
export interface Look {
  readonly o?: number;
  readonly x?: number;
  readonly y?: number;
  readonly s?: number;
  readonly sx?: number;
  readonly sy?: number;
  readonly r?: number;
  readonly line?: number;
  readonly pan?: number;
  readonly open?: number;
  readonly ink?: number;
}
const REST = { o: 1, x: 0, y: 0, s: 1, sx: 1, sy: 1, r: 0, line: 1, pan: 0, open: 1, ink: 1 } as const;
type Name = keyof typeof REST;

/** The ways to get from one look to the next, each as the four numbers of a cubic-bezier() in CSS. */
const WAYS = {
  even: [0, 0, 1, 1],
  soft: [0.45, 0, 0.25, 1],
  out: [0.16, 1, 0.3, 1],
  in: [0.7, 0, 0.84, 0],
  back: [0.34, 1.56, 0.64, 1],
} as const;
export type Way = keyof typeof WAYS;

/** Where a way stands after the part `u` of its time. */
export function ease(way: Way, u: number): number {
  const [x1, y1, x2, y2] = WAYS[way];
  const on = (a: number, b: number, k: number) => 3 * a * k * (1 - k) ** 2 + 3 * b * k ** 2 * (1 - k) + k ** 3;
  let [low, high] = [0, 1];
  for (let i = 0; i < 24; i += 1) {
    const mid = (low + high) / 2;
    if (on(x1, x2, mid) < u) low = mid;
    else high = mid;
  }
  return on(y1, y2, (low + high) / 2);
}

/** The looks that each CSS property holds. Every property has its own keys, so a thing can fade while it still moves. */
const PROPERTIES = {
  opacity: ['o'],
  transform: ['x', 'y', 's', 'sx', 'sy', 'r'],
  strokeDashoffset: ['line'],
  translate: ['pan'],
  clipPath: ['open'],
  maskPosition: ['ink'],
} as const satisfies Record<string, readonly Name[]>;
type Property = keyof typeof PROPERTIES;
interface Key { readonly at: number; readonly look: Record<Name, number>; readonly way: Way }

const short = (n: number) => String(Math.round(n * 1000) / 1000);
function css(property: Property, { o, x, y, s, sx, sy, r, line, pan, open, ink }: Record<Name, number>): string | number {
  if (property === 'opacity') return Number(short(o));
  if (property === 'strokeDashoffset') return Number(short(1 - line));
  if (property === 'translate') return pan ? `${short(-pan)}% 0` : 'none';
  if (property === 'clipPath') return `inset(0 ${short(100 - 100 * open)}% 0 0)`;
  if (property === 'maskPosition') return `${short(100 - 100 * ink)}% 0`;
  if (!x && !y && !r && s * sx === 1 && s * sy === 1) return 'none';
  return `translate(${short(x)}px,${short(y)}px) rotate(${short(r)}deg) scale(${short(s * sx)},${short(s * sy)})`;
}

/** One property of a track as numbers: which property, and its keys. A key is its moment in ms, its way, and its values. */
export type Numbers = readonly [property: number, keys: readonly (readonly number[])[]];
const ORDER = Object.keys(PROPERTIES) as readonly Property[];
const LOOKS = Object.keys(WAYS) as readonly Way[];

/** How one property looks at a moment, and from when until when it stays like that. While it changes, that is no time at all. */
export interface Moment { readonly property: Property; readonly value: string; readonly from: number; readonly until: number }

/** What the numbers of one property say about the moment `ms`. */
export function moment([nth, keys]: Numbers, ms: number): Moment {
  const property = ORDER[nth]!;
  const names = PROPERTIES[property];
  const value = (key: readonly number[], i: number) => key[i + 2] ?? REST[names[i]!];
  const n = Math.max(0, keys.findLastIndex(([at]) => at! <= ms));
  const [last, next] = [keys[n]!, keys[n + 1]];
  const rests = !next || names.every((_, i) => value(last, i) === value(next, i));
  const u = rests ? 0 : ease(LOOKS[next[1]!]!, (ms - last[0]!) / (next[0]! - last[0]!));
  const look = Object.fromEntries(names.map((name, i) => [name, value(last, i) + (u && (value(next!, i) - value(last, i)) * u)]));
  return { property, value: String(css(property, { ...REST, ...look })), from: rests ? last[0]! : ms, until: rests ? next?.[0] ?? Infinity : ms };
}

export class Track {
  readonly #keys: Record<Property, Key[]>;

  constructor(start: Look = {}) {
    const look = { ...REST, ...start };
    this.#keys = { opacity: [], transform: [], strokeDashoffset: [], translate: [], clipPath: [], maskPosition: [] };
    for (const property of ORDER) this.#keys[property].push({ at: 0, look, way: 'even' });
  }

  /** A light that is on in each of these times. Times that touch each other become one. */
  static spans(spans: readonly (readonly [from: number, to: number])[], { on = 0.15, off = 0.25 } = {}): Track {
    const light = new Track({ o: 0 });
    const joined: [number, number][] = [];
    for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
      const last = joined.at(-1);
      if (last && from < last[1] + off + 0.05) last[1] = Math.max(last[1], to);
      else joined.push([from, to]);
    }
    for (const [from, to] of joined) light.to(from, on, { o: 1 }, 'out').to(Math.max(to, from + on), off, { o: 0 });
    return light;
  }

  /** From `at`, for `long` seconds, it becomes `look`. What `look` does not name stays as it is. */
  to(at: number, long: number, look: Look, way: Way = 'soft'): this {
    for (const [property, names] of Object.entries(PROPERTIES) as [Property, readonly Name[]][]) {
      if (!names.some((name) => look[name] !== undefined)) continue;
      const keys = this.#keys[property];
      const last = keys.at(-1)!;
      if (at < last.at - 1e-6) throw new Error(`A track goes back in time: ${property} from ${short(last.at)} s to ${short(at)} s.`);
      if (at > last.at) keys.push({ at, look: last.look, way: 'even' });
      keys.push({ at: at + long, look: { ...last.look, ...look }, way });
    }
    return this;
  }

  /** How it looks at the moment `t`. */
  look(t: number): Record<Name, number> {
    const seen: Record<Name, number> = { ...REST };
    for (const [property, names] of Object.entries(PROPERTIES) as [Property, readonly Name[]][]) {
      const keys = this.#keys[property];
      const n = keys.findLastIndex(({ at }) => at <= t);
      const [from, next] = [keys[Math.max(0, n)]!, keys[n + 1]];
      const u = next && next.at > from.at ? ease(next.way, (t - from.at) / (next.at - from.at)) : 0;
      for (const name of names) seen[name] = from.look[name] + ((next?.look[name] ?? from.look[name]) - from.look[name]) * u;
    }
    return seen;
  }

  /** The moment its last change ends. */
  get end(): number {
    return Math.max(...Object.values(this.#keys).map((keys) => keys.at(-1)!.at));
  }

  /** Its numbers, for each property that changes in a picture that is `seconds` long. */
  numbers(seconds: number): Numbers[] {
    if (this.end > seconds + 1e-6) throw new Error(`A track ends at ${short(this.end)} s, after its picture (${short(seconds)} s).`);
    return ORDER.flatMap((property, nth) => {
      const keys = this.#keys[property];
      if (keys.length === 1) return [];
      return [[nth, keys.map(({ at, look, way }) => {
        const values = PROPERTIES[property].map((name) => Number(short(look[name])));
        // a value at rest at the end of the list is left out
        while (values.length > 1 && values.at(-1) === REST[PROPERTIES[property][values.length - 1]!]) values.pop();
        return [Math.round(at * 1000), LOOKS.indexOf(way), ...values];
      })] as const];
    });
  }

  /**
   * The look at one moment as a style attribute: what is on the page before anything moves. What cannot be seen in a
   * drawing is hidden, because then the browser has no work with it.
   */
  style(t: number, of: 'page' | 'drawing' = 'page'): string {
    const look = this.look(t);
    return ORDER
      .filter((property) => this.#keys[property].length > 1 || property === 'opacity')
      .map((property) => [property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`), css(property, look)] as const)
      .map(([name, value]) => (of === 'drawing' && name === 'opacity' && value === 0 ? 'visibility:hidden' : `${name}:${value}`))
      .join(';');
  }
}
