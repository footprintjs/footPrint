/** All that moves in one picture of the page: the drawing, if there is one, and the words and marks around it. */
import { colours as style, type Picture } from './iso.ts';
import { Track, type Numbers } from './track.ts';

/** The attributes of a thing that moves: its number, and how it looks before it moves. */
export interface Moving { readonly 'data-m': number; readonly style: string }

/** The first and the last line of a part of the code, counted from 0. */
export type Lines = readonly [first: number, last: number];

type Clip = Pick<Picture, 'seconds' | 'frames'>;

export class Sheet {
  readonly picture: Clip;
  /** The moment that stands on the page before anything moves. */
  readonly still: number;
  readonly #frames: (readonly Numbers[])[];

  constructor(picture: Clip, still: number) {
    [this.picture, this.still, this.#frames] = [picture, still, [...picture.frames]];
  }

  /** The same run in a second drawing, for a page that shows one or the other. The answer is the number of its first moving thing. */
  also(picture: Picture): number {
    if (picture.seconds !== this.picture.seconds) throw new Error(`Two drawings of one run have ${this.picture.seconds} s and ${picture.seconds} s.`);
    return this.#frames.push(...picture.frames) - picture.frames.length;
  }

  /** Moves something of the page together with the picture. Before that it looks as it does at the moment `at`. */
  add(track: Track, at = this.still): Moving {
    return { 'data-m': this.#frames.push(track.numbers(this.picture.seconds)) - 1, style: track.style(at) };
  }

  /**
   * Lines that come one after the other. Each one goes when the next one comes, or they all `stay` to the end. One of
   * them has to be there at the moment that stands on the page before anything moves.
   */
  lines(lines: readonly (readonly [at: number, text: string])[], { stay = false, at: still = this.still }: { stay?: boolean; at?: number } = {}): { text: string; moves: Moving }[] {
    const { seconds } = this.picture;
    const tracks = lines.map(([at], i) => {
      const ends = stay ? undefined : lines[i + 1]?.[0];
      const track = new Track({ o: 0, y: 5 }).to(at, 0.25, { o: 1, y: 0 }, 'out');
      return ends ? track.to(ends - 0.2, 0.2, { o: 0 }) : track.to(seconds - 0.25, 0.25, { o: 0 });
    });
    if (lines.length && !tracks.some((track) => track.look(still).o > 0.99)) throw new Error(`No line can be read at the still moment, ${still} s: ${lines.map(([at, text]) => `${at} ${text}`).join(' | ')}`);
    return lines.map(([, text], i) => ({ text, moves: this.add(tracks[i]!, still) }));
  }

  /** What the player needs. Ask for it last. */
  get data(): string {
    return JSON.stringify({ seconds: this.picture.seconds, frames: this.#frames }).replaceAll('<', '\\u003c');
  }
}

/** The colours of a picture, as a style attribute. */
export const colours = ({ world }: Picture): string => style(world);
