/** What Blender must know of the airfield: what each picture shows (../../turns/frames.ts), and the paper plane with its wings level. */
import { solid } from '../../flight/fold.ts';
import { FRAMES } from '../../turns/frames.ts';
import { plane } from './plane.mjs';

const LEVEL = { fold: 1, at: [0, 0], size: 1, tip: 0, turn: 0, bank: 0, spin: 0 };
export const field = async (folder) => ({ ...(await plane(folder)), frames: FRAMES, facets: solid(LEVEL) });
