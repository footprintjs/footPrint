/** What is printed on the paper of the take-off: the plan on the sheet, and what happened on each note. */
import { CanvasTexture, SRGBColorSpace, type Texture } from 'three';
import { KEEL, LONG, PRINT, STEEP } from './fold.ts';

export const [YELLOW, WHITE, RED] = ['#ffe79c', '#fffdf7', '#ffb3a1'];
const INK = '#2b1c12';
const MONO = "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
const SANS = "'Bricolage Grotesque', Inter, system-ui, sans-serif";
type Place = readonly [across: number, along: number];

function page(wide: number, high: number) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [wide, high];
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return { canvas, pen: canvas.getContext('2d')!, map };
}
/** When the letters of the site are there, it is written again with them. */
const lettered = (font: string, write: () => void) => { document.fonts.load(font).then(write, () => {}); };

/** The sheet with the plan on it, and with the lines where it was folded before. */
export function plan(names: readonly string[]): Texture {
  const [W, H, CELL] = [1024, Math.round((1024 * LONG) / 2), 51.2];
  const { pen, map } = page(W, H);
  const at = ([across, along]: Place): [number, number] => [((across + 1) / 2) * W, (along / LONG) * H];
  const line = (from: readonly [number, number], to: readonly [number, number], colour: string, wide: number, off = 0) => {
    [pen.strokeStyle, pen.lineWidth] = [colour, wide];
    pen.beginPath();
    pen.moveTo(from[0] + off, from[1] + off);
    pen.lineTo(to[0] + off, to[1] + off);
    pen.stroke();
  };
  const write = () => {
    pen.fillStyle = YELLOW;
    pen.fillRect(0, 0, W, H);
    for (let i = 0; i * CELL <= Math.max(W, H); i++) for (const [from, to] of [[[i * CELL, 0], [i * CELL, H]], [[0, i * CELL], [W, i * CELL]]] as const) line(from, to, '#e8c96d', i % 5 ? 1.2 : 2.6);
    const signs = PRINT.flatMap(({ fill, outline }) => {
      pen.beginPath();
      outline.forEach((place, i) => pen[i ? 'lineTo' : 'moveTo'](...at(place)));
      pen.closePath();
      pen.fillStyle = fill;
      pen.fill();
      if (fill === INK) return [];
      [pen.strokeStyle, pen.lineWidth, pen.lineJoin] = [INK, 5, 'round'];
      pen.stroke();
      const middle = (k: 0 | 1) => { const all = outline.map((place) => place[k]); return (Math.min(...all) + Math.max(...all)) / 2; };
      return [at([middle(0), middle(1)])];
    });
    // a fold is a light line with a thin shadow beside it
    const fold = (from: Place, to: Place) => { line(at(from), at(to), 'rgb(150 112 30 / 0.3)', 3, 1.6); line(at(from), at(to), 'rgb(255 250 226 / 0.75)', 2.4, -0.8); };
    for (const half of [1, -1]) { fold([0, 0], [half, 1]); fold([0, 0], [half, STEEP]); fold([half * KEEL, KEEL * STEEP], [half * KEEL, LONG]); }
    fold([0, 0], [0, LONG]);
    // the names read from the tail to the nose, and a long one takes two lines
    [pen.fillStyle, pen.textAlign, pen.textBaseline] = [INK, 'center', 'middle'];
    signs.forEach((place, i) => {
      const lines = (names[i]!.length > 9 ? names[i]!.split(' ') : [names[i]!]);
      pen.save();
      pen.translate(...place);
      pen.rotate(-Math.PI / 2);
      pen.font = `750 ${lines.length > 1 ? 45 : 48}px ${SANS}`;
      lines.forEach((words, k) => pen.fillText(words, 0, 3 + (k - (lines.length - 1) / 2) * 42, 210));
      pen.restore();
    });
    map.needsUpdate = true;
  };
  write();
  lettered(`750 46px ${SANS}`, write);
  return map;
}

export interface Note { readonly step: string; readonly text: string; readonly bad: boolean }
/** One note. It is written again when its place is known, or when the note gets another shape. */
export function noted({ step, text, bad }: Note) {
  const { canvas, pen, map } = page(8, 8);
  let written = '';
  const write = (wide: number, high: number, known: boolean) => {
    const key = `${Math.round(wide)} ${Math.round(high)} ${known}`;
    if (key === written) return;
    written = key;
    const k = Math.min(4, 720 / wide);
    const [w, h] = [Math.round(wide * k), Math.round(high * k)];
    if (canvas.width !== w || canvas.height !== h) { [canvas.width, canvas.height] = [w, h]; map.dispose(); }
    pen.fillStyle = bad ? RED : WHITE;
    pen.fillRect(0, 0, w, h);
    const line = wide / high > 3.4;
    const px = k * (line ? Math.min(18, wide / 16.6, high / 1.55) : Math.min(18.4, (wide - 14) / 7.9, high / 3));
    [pen.textBaseline, pen.textAlign] = ['middle', line ? 'left' : 'center'];
    const put = (what: string, x: number, y: number, colour: string, weight: number, size = px) => { [pen.font, pen.fillStyle] = [`${weight} ${size}px ${MONO}`, colour]; pen.fillText(what, x, y); };
    const [x, y] = line ? [px * 0.9, h / 2 + px * 0.06] : [w / 2, h / 2 - px * 0.66];
    if (known) put(step, x, y, '#a8410f', 700); else put('?', line ? x + px * 1.4 : x, y, '#d3351c', 700, px * 1.35);
    put(text, line ? x + px * 5.9 : x, line ? y : h / 2 + px * 0.72, INK, 600);
    map.needsUpdate = true;
  };
  lettered(`600 20px ${MONO}`, () => { written = ''; });
  return { map, write };
}
