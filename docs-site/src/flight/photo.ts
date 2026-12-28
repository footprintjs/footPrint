/** The paper plane as one picture (../real/pictures/plane.webp), for small windows: how it is held there, and where the picture goes in a drawing. */
import { solid, type Pose } from './fold.ts';

/** Half of the sheet is 1 wide, and the middle of the plane is at 0. */
export const HELD: Pose = { fold: 1, at: [0, 0], size: 1, tip: 47, turn: -33, bank: -11, spin: 0 };
const range = (axis: 0 | 1, air = 0.05): readonly [number, number] => {
  const all = solid(HELD).flatMap(({ corners }) => corners.map((corner) => corner[axis]));
  return [Math.min(...all) - air, Math.max(...all) + air];
};
const [[left, right], [top, foot]] = [range(0), range(1)];
/** What the picture shows of it. */
export const FRAME = { x: left, y: top, width: right - left, height: foot - top } as const;

/** The place of the picture when half of the sheet is `size` wide. */
export const photo = (size: number): typeof FRAME => {
  const n = (value: number) => Math.round(value * size * 100) / 100;
  return { x: n(FRAME.x), y: n(FRAME.y), width: n(FRAME.width), height: n(FRAME.height) };
};
