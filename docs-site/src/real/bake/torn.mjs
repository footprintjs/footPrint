/**
 * Draws the torn edge of a sheet of paper, as two masks that can be laid side by side without an end: what is printed
 * ends first, and under it the white inside of the paper comes out. Run it with `node src/real/bake/torn.mjs`.
 */
import { writeFileSync } from 'node:fs';

const [WIDE, HIGH, STEP] = [960, 60, 3];
let seed = 20261227;
const random = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), seed | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
/** Soft noise around 0 that begins again after `WIDE`. */
const noise = (size) => {
  const n = Math.round(WIDE / size);
  const at = Array.from({ length: n }, () => random() * 2 - 1);
  return (x) => { const p = (x / WIDE) * n; const i = Math.floor(p); const u = p - i; return at[i % n] + (at[(i + 1) % n] - at[i % n]) * u * u * (3 - 2 * u); };
};
const [wide, mid, small, fine, deep, thread] = [noise(160), noise(42), noise(13), noise(4), noise(30), noise(3.2)];
const print = (x) => 17 + wide(x) * 7 + mid(x) * 4.4 + small(x) * 1.9 + fine(x) * 0.9;
const inside = (x) => print(x) + 3.4 + Math.max(0, 0.45 + deep(x)) * 9 + small(x + 400) * 1.3 + Math.abs(thread(x)) * 2.6;
const mask = (edge) => {
  const points = Array.from({ length: WIDE / STEP + 1 }, (_, i) => `${i * STEP} ${edge(i * STEP).toFixed(1)}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDE}" height="${HIGH}" viewBox="0 0 ${WIDE} ${HIGH}"><path d="M0 -1L${points.join('L')}L${WIDE} -1Z"/></svg>\n`;
};
for (const [name, edge] of [['torn-print', print], ['torn-inside', inside]]) writeFileSync(new URL(`../pictures/${name}.svg`, import.meta.url), mask(edge));
