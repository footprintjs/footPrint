/** The two reels and the tape on top of a recorder. `turns` says how each reel turns. */
import { flat, type At } from '../motion/iso.ts';

const REEL = '<circle r="12.500" class="reel"/><path d="M0 -8.500V8.500M-7.400 4.200L7.400 -4.200M-7.400 -4.200L7.400 4.200" class="spoke"/><circle r="3" class="hub"/>';
export const reels = ([x, y, z = 0]: At, turns: () => string): string =>
  flat([x, y, z], '<path d="M-20 -13H20" class="tape"/>') + [-20, 20].map((dx) => flat([x + dx, y, z], `<g ${turns()}>${REEL}</g>`)).join('');
