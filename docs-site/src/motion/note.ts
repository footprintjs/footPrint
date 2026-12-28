/** A sheet of paper in front of a picture, with lines that are written while the picture plays: a state, a list, what a tool says about itself. */
import { safe, under, type Scene } from './iso.ts';
import { Track } from './track.ts';

/** What stands in one line, and from when until when. A line that is `struck` is crossed out before it goes. */
export interface Written { readonly text: string; readonly from?: number; readonly to?: number; readonly struck?: number; readonly kind?: string }
interface Look { readonly wide: number; readonly title?: string; readonly from?: number }

/** How high a line is, and how wide a letter. */
const [LINE, LETTER, LEFT] = [17, 7.23, 11];
const n = (value: number) => String(Math.round(value * 10) / 10);

/** Its upper left corner is at [x, y] of the picture, measured from the middle of the world. The answer is where its foot is. */
export function note(scene: Scene, [x, y]: readonly [number, number], rows: readonly (Written | readonly Written[])[], { wide, title, from = 0 }: Look): number {
  const top = title ? 24 : 7;
  const high = top + rows.length * LINE + 8;
  scene.keeps(x, y, x + wide, y + high);
  scene.add('air', under(x, y), (follow) => {
    const lines = rows.map((row, i) => [row].flat().map(({ text, from: comes = 0, to, struck, kind = '' }) => {
      const foot = n(top + i * LINE + 12.5);
      const there = new Track({ o: comes ? 0 : 1 });
      if (comes) there.to(comes, 0.2, { o: 1 }, 'out');
      if (to) there.to(to, 0.2, { o: 0 });
      const spaces = text.length - text.trimStart().length;
      const at = LEFT + spaces * LETTER;
      const long = text.trim().length * LETTER;
      const mark = comes ? `<rect class="fresh" x="${n(at - 3)}" y="${n(top + i * LINE + 1)}" width="${n(long + 6)}" height="15" rx="3" ${follow(new Track({ o: 0 }).to(comes, 0.15, { o: 1 }, 'out').to(comes + 1.1, 0.6, { o: 0 }))}/>` : '';
      const line = struck ? `<path class="struck" d="M${n(at)} ${n(Number(foot) - 4)}h${n(long)}" pathLength="1" ${follow(new Track({ line: 0 }).to(struck, 0.35, { line: 1 }))}/>` : '';
      return `<g class="${kind}"${comes || to ? ` ${follow(there)}` : ''}>${mark}<text x="${n(at)}" y="${foot}">${safe(text.trim())}</text>${line}</g>`;
    }).join('')).join('');
    const body = `<rect width="${wide}" height="${high}" rx="5"/>${title ? `<text class="head" x="${LEFT}" y="16.5">${safe(title)}</text>` : ''}${lines}`;
    return `<g class="note" transform="translate(${n(x)} ${n(y)})">${from ? `<g ${follow(new Track({ o: 0, y: 8 }).to(from, 0.35, { o: 1, y: 0 }, 'out'))}>${body}</g>` : body}</g>`;
  }, 400);
  return y + high;
}
