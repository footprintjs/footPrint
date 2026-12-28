/** Code on paper. AI brings it to a box on a card, and the order shows it on its back while it walks through that box. */
import { Group, Mesh, MeshBasicMaterial, PlaneGeometry, type Object3D } from 'three';
import { printed, put, type V } from '../../film/things.ts';
import { CHANGE, CODE, houseOf } from '../plan.ts';
import { CREAM, INK, KINDS, fontOf, oblong, sheet } from './cut.ts';

const PX = 704; // how wide a page is
export const DARK = '#22100a';
type Pen = CanvasRenderingContext2D;
/** A page that is written again when it has something else to say. */
export function page(to: Object3D, wide: number, tall: number, at: V, write: (pen: Pen, high: number, ...what: readonly string[]) => void, ...first: readonly string[]): (...what: readonly string[]) => void {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [PX, Math.round((PX * tall) / wide)];
  const pen = canvas.getContext('2d')!;
  let now = first;
  const again = () => { pen.clearRect(0, 0, canvas.width, canvas.height); pen.textBaseline = 'middle'; write(pen, canvas.height, ...now); };
  const map = printed(canvas, [fontOf(50, true), fontOf(50)], again);
  const mesh = put(to, new Mesh(new PlaneGeometry(wide, tall), new MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })), at);
  mesh.renderOrder = 2;
  return (...what) => {
    if (what.length === now.length && what.every((one, i) => one === now[i])) return;
    now = what;
    again();
    map.needsUpdate = true;
  };
}
/** The sign of a step as it is in a flowchart, and beside it its name. */
function head(pen: Pen, id: string, y: number) {
  const { name, kind } = houseOf(id);
  pen.fillStyle = KINDS[kind][0];
  pen.beginPath();
  if (kind === 'rule') for (const [x, dy] of [[52, -20], [104, -20], [124, 0], [104, 20], [52, 20], [32, 0]] as const) pen.lineTo(x, y + dy);
  else pen.roundRect(32, y - 20, 92, 40, kind === 'end' ? 20 : 6);
  pen.fill();
  [pen.font, pen.fillStyle] = [fontOf(50), '#fff3ea'];
  pen.fillText(name, 146, y + 2);
}
/** Lines of code, between two heights. What stands in quotes has a colour of its own. */
export function lines(pen: Pen, code: readonly string[], from: number, until: number) {
  const px = Math.min(56, (PX - 60) / (Math.max(...code.map((line) => line.length)) * 0.6), (until - from) / code.length / 1.16);
  const first = (from + until) / 2 - ((code.length - 1) * px * 1.22) / 2;
  pen.font = fontOf(px, true);
  code.forEach((line, i) => {
    // one letter after the other, because the font joins some of them to one sign
    let quoted = false;
    [...line].forEach((letter, k) => {
      const quote = letter === "'" || letter === '`';
      pen.fillStyle = quote || quoted ? '#ffc46b' : '#fff3ea';
      pen.fillText(letter, 32 + k * px * 0.6, first + i * px * 1.22);
      if (quote) quoted = !quoted;
    });
  });
}
/** The card that AI brings. */
export function card(to: Object3D): { readonly all: Group; show(id: string): void } {
  const [wide, tall] = [8.8, 4.7];
  const all = put(to, new Group());
  sheet(all, oblong(wide + 0.4, tall + 0.4, 0.5), CREAM, [0, 0, -0.08], { thick: 0.08 });
  sheet(all, oblong(wide, tall, 0.35), DARK, [0, 0, 0], { thick: 0.08, edge: DARK, lit: true });
  const show = page(all, wide, tall, [0, 0, 0.02], (pen, high, id) => { head(pen, id!, 56); lines(pen, CODE[id!]!, 92, high - 22); }, 'add');
  return { all, show };
}
/** The back of the order: above the code of the step it walks through, and below it what the steps have written so far. */
export function back(to: Object3D, wide: number, tall: number, at: V) {
  const all = put(to, new Group(), at);
  sheet(all, oblong(wide + 0.1, tall + 0.1, 0.16), CREAM, [0, 0, -0.02], { thick: 0.05, shadow: false });
  sheet(all, oblong(wide, tall, 0.12), DARK, [0, 0, 0.02], { thick: 0.04, edge: DARK, lit: true });
  return page(all, wide, tall, [0, 0, 0.03], (pen, high, id, fixed, runs, ...wrote) => {
    const label = high * 0.66;
    if (runs) { pen.fillStyle = '#4a2a12'; pen.fillRect(0, 84, PX, label - 92); pen.fillStyle = '#ffc93a'; pen.fillRect(0, 84, 12, label - 92); }
    head(pen, id!, 44);
    lines(pen, CODE[id!]!.map((line) => (fixed ? line.replace(...CHANGE) : line)), 88, label - 14);
    pen.fillStyle = '#fffdf4';
    pen.beginPath();
    pen.roundRect(10, label, PX - 20, high - label - 10, 16);
    pen.fill();
    // the newest value is marked
    wrote.slice(-4).forEach((one, i, few) => {
      const [x, y, w, h] = [22 + (i % 2) * 336, label + 12 + Math.floor(i / 2) * 76, 324, 68];
      if (i === few.length - 1) { pen.fillStyle = '#ffd34d'; pen.beginPath(); pen.roundRect(x, y, w, h, 12); pen.fill(); }
      [pen.fillStyle, pen.font] = [INK, fontOf(40, true, 700)];
      pen.fillText(one, x + 14, y + h / 2 + 2, w - 28);
    });
  }, 'add', '', '');
}
