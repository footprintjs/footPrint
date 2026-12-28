/**
 * The run as a paper plane, the one of the home page (../flight/fold.ts) seen from above. It flies along a way, leans into
 * the corners, and lands on each block that is at work.
 */
import { drawn, plane } from '../flight/fold.ts';
import { seen, type At } from './floor.ts';
import { Track } from './track.ts';

/** Half of the width of its sheet, how high it flies, and how far in front of the middle of a block it lands, so that the name can be read. */
const [SIZE, HIGH, FRONT] = [19, 32, 8];

/** A point of its way: when it comes there and when it leaves, and how high the block there is. 0 is the floor. */
export interface Post { readonly at: At; readonly comes: number; readonly leaves: number; readonly top: number }

/** What moves: the place on the floor, how high it is over it, its shadow, and where its nose points. */
export interface Flight { readonly over: Track; readonly lift: Track; readonly shade: Track; readonly nose: Track }

const degrees = (from: At, to: At) => (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI;
/** The shorter way around. */
const around = (from: number, to: number) => from + ((((to - from) % 360) + 540) % 360) - 180;

export function flight(posts: readonly Post[]): Flight {
  const [first, last] = [posts[0]!, posts.at(-1)!];
  const lands = ({ comes, leaves, top }: Post) => top > 0 && leaves - comes >= 0.3;
  const [x, y] = [seen([0, FRONT])[0], (top: number) => seen([0, FRONT, top + 2])[1]];
  const place = (post: Post) => { const [x, y] = seen([post.at[0], post.at[1]]); return { x, y }; };
  const on = (post: Post) => (lands(post) ? { x, y: y(post.top) } : { x: 0, y: -HIGH });
  const under = (post: Post) => (lands(post) ? { x, y: y(post.top), s: 1 } : { x: 0, y: 0, s: 0.86 });

  const over = new Track({ o: 0, ...place(first) }).to(first.comes, 0.2, { o: 1 });
  const [lift, shade] = [new Track(on(first)), new Track(under(first))];
  let turned = degrees(first.at, posts[1]!.at);
  const nose = new Track({ r: turned });
  posts.slice(1).forEach((post, i) => {
    const before = posts[i]!;
    const long = post.comes - before.leaves;
    over.to(before.leaves, long, place(post), 'even');
    const [ups, downs] = [Math.min(0.45, long * 0.45), Math.min(0.5, long * 0.5)];
    if (lands(before)) [lift, shade].forEach((track, n) => track.to(before.leaves, ups, n ? { x: 0, y: 0, s: 0.86 } : { x: 0, y: -HIGH }));
    if (lands(post)) [lift, shade].forEach((track, n) => track.to(post.comes - downs, downs, (n ? under : on)(post)));
    const next = posts[i + 2];
    if (!next) return;
    const to = around(turned, degrees(post.at, next.at));
    if (Math.abs(to - turned) < 1) return;
    // around the corner in the air, or on the block before it leaves
    const half = Math.min(0.15, long * 0.45, (next.comes - post.leaves) * 0.45);
    const from = lands(post) ? post.leaves - 2 * half : post.leaves - half;
    nose.to(from, half, { r: (turned + to) / 2, sy: 0.7 }, 'even').to(from + half, half, { r: to, sy: 1 }, 'even');
    turned = to;
  });
  over.to(last.leaves, 0.3, { o: 0 });
  return { over, lift, shade, nose };
}

const marks = plane({ fold: 1, at: [0, 0], size: SIZE, tip: 0, turn: 0, bank: 0, spin: 0 });
/** Its drawing, once for all pictures of a page: `#plane`, and `#plane-shade` for its shadow. */
export const PLANE = `<g id="plane">${drawn(marks, 1.3)}</g><path id="plane-shade" d="${marks.filter(({ line }) => !line).map(({ d }) => d).join('')}"/>`;
