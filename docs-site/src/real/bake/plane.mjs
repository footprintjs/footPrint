/** What Blender must know of the paper plane: its corners from the numbers of the page (../../flight/fold.ts), and a sheet with the plan on it. */
import { join } from 'node:path';
import sharp from 'sharp';
import { LONG, NAMES, PRINT, solid } from '../../flight/fold.ts';
import { FRAME, HELD } from '../../flight/photo.ts';

const [WIDE, INK, CELL] = [1024, '#2b1c12', 51.2];
const HIGH = Math.round((WIDE * LONG) / 2);
const at = ([across, along]) => [((across + 1) / 2) * WIDE, (along / LONG) * HIGH];

/** The sheet as ../../flight/prints.ts draws it on the page. */
function sheet() {
  const lines = Array.from({ length: Math.ceil(HIGH / CELL) + 1 }, (_, i) => `<path d="M${i * CELL} 0V${HIGH}M0 ${i * CELL}H${WIDE}" stroke="#e8c96d" stroke-width="${i % 5 ? 1.2 : 2.6}"/>`).join('');
  const shapes = PRINT.map(({ fill, outline }) => `<path d="M${outline.map((place) => at(place).join(' ')).join('L')}Z" fill="${fill}"${fill === INK ? '' : ` stroke="${INK}" stroke-width="5" stroke-linejoin="round"`}/>`).join('');
  const signs = PRINT.filter(({ fill }) => fill !== INK).map(({ outline }, i) => {
    const middle = (k) => { const all = outline.map((place) => place[k]); return (Math.min(...all) + Math.max(...all)) / 2; };
    const lines = NAMES[i].length > 9 ? NAMES[i].split(' ') : [NAMES[i]];
    return `<g transform="translate(${at([middle(0), middle(1)]).join(' ')}) rotate(-90)">${lines.map((words, k) => `<text y="${17 + (k - (lines.length - 1) / 2) * 42}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="42" fill="${INK}">${words}</text>`).join('')}</g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDE}" height="${HIGH}"><rect width="100%" height="100%" fill="#ffe79c"/>${lines}${shapes}${signs}</svg>`;
}

export async function plane(folder) {
  const print = join(folder, 'plan-print.png');
  await sharp(Buffer.from(sheet())).png().toFile(print);
  return { print, frame: FRAME, facets: solid(HELD) };
}
