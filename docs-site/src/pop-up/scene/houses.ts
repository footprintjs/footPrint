/** The steps. Each one is a paper gate that folds up from the sheet, as in a pop-up book: its front, its back and its roof stay joined. It is plain paper with a line around it, as in the drawing, until its code falls into it. */
import { Group, type Object3D } from 'three';
import { ease, win } from '../../film/math.ts';
import { fade, put } from '../../film/things.ts';
import { BECAUSE, HOUSES, bright, builtAt, landsAt, stands, type House } from '../plan.ts';
import { T } from '../script.ts';
import { CREAM, INK, KINDS, dyed, oblong, sheet, six, size, wall, words, type Act } from './cut.ts';

const { sin, cos, hypot, PI } = Math;
export const GATE = { wide: 4.3, high: 3.9 };
const PLAIN = '#fffdf5';
const LINE = 0.2; // the line around a box
const roof = ({ kind, wide, deep }: House, more = 0) => (kind === 'rule' ? six(wide + more * 2, deep + more * 2, 2) : oblong(wide + more * 2, deep + more * 2, kind === 'end' ? 9 : 0.5));

function build(to: Object3D, one: House) {
  const { name, code, kind, x, z, wide, deep, high } = one;
  const [light, dark] = KINDS[kind];
  // a plate that covers what was drawn there
  const plate = put(to, new Group(), [x, 0.026, z]);
  const flat = put(plate, new Group());
  flat.rotation.x = -PI / 2;
  sheet(flat, oblong(wide + 1.3, deep + 1.5, 0.7), '#fff3cf', [0, 0, 0], { thick: 0.02, shadow: false });
  const all = put(to, new Group(), [x, 0, z]);
  const face = kind === 'step' ? wide : wide - 2;
  // the colour begins where the code falls in: in the middle of the roof, and then it runs down the walls
  const lids = [hypot(wide, deep) / 2 + LINE, [0, 0]] as const;
  const walls = [hypot(face / 2, high) + LINE, [0, high]] as const;
  const paper = (plain: string, color: string, [reach, from]: typeof lids | typeof walls) => dyed(plain, color, from, reach);
  const [lid, rim] = [paper(PLAIN, light, lids), paper(INK, CREAM, lids)];
  const [near, far, line] = [paper(PLAIN, light, walls), paper(PLAIN, dark, walls), paper(INK, CREAM, walls)];
  const side = (at: number, { material }: typeof near) => {
    const hinge = put(all, new Group(), [0, 0, at]);
    sheet(hinge, wall(face, high, GATE.wide, GATE.high), material, [0, 0, 0], { edge: line.material });
    sheet(hinge, wall(face + LINE * 2, high + LINE, GATE.wide - LINE * 2, GATE.high - LINE), line.material, [0, 0, -0.03], { thick: 0.08, edge: line.material });
    return hinge;
  };
  const [front, back] = [side(deep / 2, near), side(-deep / 2, far)];
  // its name in the code. Who walks through it cannot see the name on the roof, so it stands here too
  const [title, text] = [words(front, name, 1, [0, high - 0.66, 0.02], { most: face - 0.8 }), words(front, code, 0.46, [0, high - 0.8, 0.02], { mono: true, most: face - 0.4 })];
  const top = put(all, new Group());
  const lies = put(top, new Group());
  lies.rotation.x = -PI / 2;
  sheet(lies, roof(one, 0.24), rim.material, [0, 0, -0.02], { thick: 0.1, edge: rim.material });
  sheet(lies, roof(one), lid.material, [0, 0, 0.1], { thick: 0.1, edge: rim.material });
  words(lies, name, 1.42, [0, 0, 0.12], { color: INK, most: wide - (kind === 'step' ? 0.8 : 2.4) });
  return { one, top, set(much: number, jump: number, inside: number, color: number) {
    size(plate, win(0.1, 0.6, much));
    all.visible = much > 0.012;
    if (!all.visible) return;
    for (const each of [lid, rim]) each.pour(win(0, 0.45, color));
    for (const each of [near, far, line]) each.pour(win(0.3, 1, color));
    fade(title, inside);
    text.position.y = high - 0.8 - inside * 0.62;
    const angle = (much * PI) / 2;
    front.rotation.x = back.rotation.x = angle - PI / 2;
    top.position.set(0, high * sin(angle) + 0.04, -high * cos(angle));
    all.scale.set(1 + jump * 0.06, 1 - jump * 0.17, 1 + jump * 0.06);
  } };
}
/** Something lands on a box: it gives way, comes up a little too far, and is still again. */
const lands = (at: number, t: number) => (t < at ? 0 : t < at + 0.025 ? (t - at) / 0.025 : Math.cos(Math.min(1, (t - at - 0.025) / 0.14) * PI * 2.5) * (1 - win(at + 0.025, at + 0.165, t)));
export function houses(to: Object3D): { act: Act; topOf: (id: string) => Object3D } {
  const all = HOUSES.map((one) => build(to, one));
  const act: Act = (t) => all.forEach(({ one: { id }, set }) => {
    const because = BECAUSE.find((one) => one === id);
    const jump = lands(builtAt(id), t) + (because ? lands(landsAt(because), t) * 0.7 : 0) + (id === 'tier' ? lands(T.fixed, t) : 0);
    set(stands(id, t), jump, win(T.filled + 0.1, T.walks, t) * (1 - ease.inOut(win(T.there, T.there + 0.2, t))), bright(id, t));
  });
  return { act, topOf: (id) => all.find(({ one }) => one.id === id)!.top };
}
