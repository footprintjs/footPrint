/** What the eye sees in the story: it looks at the sheet from around it, walks along behind the order, and flies back over its prints. */
import { Vector3 } from 'three';
import { ease, lerp, win } from '../../film/math.ts';
import { FAR, on, over, traced, walker } from '../plan.ts';
import { T } from '../script.ts';
import type { Shot, Shots } from './eye.ts';

const narrow: readonly Shot[] = [
  [0, 0.6, 1, -2, 34, 44, 33, -15], [0.45, 0.6, 1, -4, 36, 48, 36, -6],
  [1.05, 0, 0, -6, 46, 72, 62, 0], [1.62, 0, 0, -6, 45, 70, 62, 4],
  [2.2, 0, 4, 2, 46, 50, 32, 8], [2.65, 0, 4, 4, 38, 40, 26, 2],
  [3.0, -2.5, 6.5, 14, 35, 34, 15, -4], [3.6, -2.5, 6.5, 14, 33, 33, 14, 3],
  [4.05, 0, 0, -4, 46, 70, 52, 0], [4.4, -1, 1, 2, 34, 42, 38, 12], [4.85, -1, 2, 8, 22, 26, 22, 14],
  // with AI from box to box: near enough to read the first cards, and at the end the whole world is there
  [5.08, -4.5, 8, 20, 13.5, 18.5, 19, 8], [5.24, -4.4, 8, 18.5, 13.5, 18.5, 20, 5], [5.5, -3.8, 8, 11.6, 13.5, 18.5, 20, 1], [5.64, -3.4, 7.8, 9.5, 14, 19, 21, -2], [5.9, -1.2, 7, 1, 20, 24, 26, -6], [6.12, -1.6, 6, -9, 32, 32, 31, -8], [6.27, -2.6, 6, -14, 36, 38, 33, -8], [6.42, 1.6, 5, -17, 36, 39, 34, -7], [T.filled + 0.12, 0.4, 3, -14, 35, 44, 34, -4],
  [T.there + 0.1, 3.6, 3.7, -41, 11.6, 12, 13, 47], [T.trace - 0.2, 3.8, 3.7, -41, 11, 11.6, 11, 41], [T.opens - 0.04, -3.9, 6.2, 11.6, 14, 14, 9, 16], [T.fix - 0.05, -3.9, 6.2, 11.6, 13.2, 13.2, 7, 6], [T.fixed + 0.04, -3.9, 6, 11.6, 15, 16, 12, 0],
  [T.again + 0.16, -3, 1, -5, 30, 38, 46, 6], [T.again + 0.48, -4, 1, -19, 30, 36, 46, 10], [T.glad, 3.6, 3.7, -41, 11.8, 12, 13, 47], [T.shuts - 0.06, 3.6, 3.7, -41, 11.4, 12, 12, 43],
  [T.logo + 0.38, 1.8, 0, 0.6, 46, 68, 86, 0], [T.end, 1.8, 0, 0.6, 44, 66, 86, 0],
];
const wide: readonly Shot[] = narrow.map(([when, x, y, z, across, tall, high, around]) => {
  const asks = when >= 3 && when <= 3.6; // the customer stands clear of the words
  return [when, asks ? -7 : x, y, z, asks ? 48 : across, tall * (when < 0.6 ? 0.78 : when > T.shuts ? 1 : asks ? 1.15 : 0.84), high, around];
});

const S = FAR.standard;
const [ahead, behind, walks] = [new Vector3(), new Vector3(), new Vector3()];
function follow(t: number, clock: number, place: Vector3, at: Vector3): void {
  // behind the order, low, through every gate
  const rides = ease.inOut(win(T.filled + 0.12, T.walks + 0.16, t)) * (1 - ease.inOut(win(T.there - 0.02, T.there + 0.28, t)));
  if (rides > 0) {
    const { far } = walker(t, clock);
    // after the second gate it goes up over the roofs, and at the fork it sees both ways
    const [up, above] = [ease.inOut(win(S.tier + 13.4, S.tier + 19, far)), ease.inOut(win(S.tier + 17, S.pick + 5, far))];
    on('standard', far - 10.8, behind);
    on('standard', far + 2.4, ahead);
    const x = lerp(0.6, on('standard', far, walks).x, win(S.pick + 5, S.standard - 4, far) * 0.94);
    const { z } = ahead;
    behind.set(lerp(behind.x, x, above), lerp(3.05, 9, up) + above * 13, lerp(behind.z, z + 15.5, above));
    ahead.set(lerp(ahead.x, x, above), lerp(2.5, 1, above), lerp(z, z - 1.5, above));
    place.lerp(behind, rides);
    at.lerp(ahead, rides);
  }
  // and back over the prints, from the answer to its cause
  const flies = ease.inOut(win(T.trace - 0.16, T.trace + 0.14, t)) * (1 - ease.inOut(win(T.traced + 0.02, T.opens, t)));
  if (flies > 0) {
    const far = Math.max(S.add, traced(t));
    const { y } = over(far);
    on('standard', far, ahead);
    behind.set(ahead.x * 0.86, 19 + y * 0.4, ahead.z + 22);
    ahead.set(ahead.x * 0.96, 3 + y * 0.6, ahead.z + 1);
    place.lerp(behind, flies);
    at.lerp(ahead, flies);
  }
}
export const SHOTS: Shots = { narrow, wide, begins: [0.4, 0.85], ends: [T.shuts, T.logo + 0.2], follow };
