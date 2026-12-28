/** Who is in the story. All of them are cut out of paper: an order with two legs, a customer, and the AI. */
import { BoxGeometry, CylinderGeometry, Group, Shape, type Object3D } from 'three';
import { ease, lerp, win } from '../../film/math.ts';
import { put, solid } from '../../film/things.ts';
import { BUILDS, FAR, LONG, builtAt, heads, houseOf, on, type Walker } from '../plan.ts';
import type { Runs } from '../runs.ts';
import { T } from '../script.ts';
import { back, card } from './code.ts';
import { CREAM, disc, oblong, paint, poly, sheet, size, stick, words, type Act } from './cut.ts';

/** A sheet on a cream one that is a little larger, as a sticker has it. */
const sticker = (to: Object3D, w: number, h: number, color: string, at: readonly [number, number, number], round = 0.3) => {
  sheet(to, oblong(w + 0.26, h + 0.26, round + 0.12), CREAM, [at[0], at[1], at[2] - 0.06], { thick: 0.06, lit: true });
  return sheet(to, oblong(w, h, round), color, at, { thick: 0.06, lit: true });
};

/** Which of its values an order has on a flag: every one, or only the last two. */
export type Flags = 'all' | 'last';
/** The order: a parcel that walks. Its back shows the code that runs now and what the steps have written. The newest value is on a flag too. */
export function order(to: Object3D, { before, after }: Runs): (now: Walker, flags: Flags) => void {
  const all = put(to, new Group());
  const box = put(all, new Group());
  solid(box, carton(2.6, 2, 1.7), [paint('#dfa15c'), paint('#c98743')], [0, 0, 0]);
  sheet(box, oblong(0.42, 1.98, 0.02), '#fff1cf', [0, 1.02, 0.88], { thick: 0.03, shadow: false });
  const legs = [-1, 1].map((side) => {
    const leg = put(all, new Group(), [side * 0.55, 1.05, 0]);
    solid(leg, new CylinderGeometry(0.13, 0.13, 0.95, 8).translate(0, -0.45, 0), paint('#8a4a1f'));
    const shoe = new Shape().moveTo(-0.34, 0).lineTo(-0.36, 0.42).quadraticCurveTo(-0.05, 0.5, 0.12, 0.3).quadraticCurveTo(0.62, 0.3, 0.66, 0).closePath();
    const foot = sheet(leg, shoe, '#c2501d', [0.24, -1.05, 0], { thick: 0.48, edge: '#a03c12' });
    foot.rotation.y = Math.PI / 2;
    return leg;
  });
  const shows = back(box, 2.44, 1.86, [0, 1.0, 0.9]);
  const sets = [before, after].map((run, k) => {
    const way = k ? 'express' : 'standard';
    const steps = run.steps.map(({ stage, writes: [wrote] }) => ({ id: stage, far: FAR[way][stage as 'add'], wrote }));
    // the step that decides writes nothing on the order
    const rows = steps.flatMap(({ wrote, far }) => (wrote ? [[...wrote, far] as const] : []));
    const flags = rows.map(([key, value], i) => {
      const flag = put(box, new Group(), [0, 2, 0.1]);
      stick(flag, 0.9, [0, 0, 0], 0.05);
      const aside = i === rows.length - 1 ? 1.5 : 0; // the last one stands clear of the gate
      const text = words(flag, `${key}: ${value}`, 0.62, [aside, 1.45, 0.08], { mono: true, weight: 700 });
      sticker(flag, text.wide + 0.5, 1.05, '#ffd34d', [aside, 1.45, 0.04]);
      return flag;
    });
    return { way, steps, flags, far: rows.map(([, , far]) => far) };
  });
  const [here, next] = [on('standard', 0), on('standard', 0)];
  return (now, which) => {
    size(all, now.size * 1.12);
    if (!all.visible) return;
    on(now.way, now.far, here);
    on(now.way, now.far + 0.1, next);
    const stride = now.far * 2.5;
    all.position.set(here.x, Math.abs(Math.sin(stride)) * 0.2, here.z);
    all.rotation.set(0, heads(now.way, now.far), Math.cos(stride) * 0.05);
    legs.forEach((leg, i) => { leg.rotation.x = Math.sin(stride + (i ? Math.PI : 0)) * 0.6; });
    box.position.y = 1;
    for (const { way, steps, flags, far } of sets) {
      const mine = way === now.way;
      if (mine) {
        // on the way to the next step its code comes, and inside of that step it runs
        const step = steps.findLast((_, i) => !i || now.far > steps[i - 1]!.far + 3.2)!;
        const runs = Math.abs(now.far - step.far) < 3;
        shows(step.id, way === 'express' ? 'fixed' : '', runs ? 'runs' : '', ...steps.flatMap(({ wrote, far }) => (wrote && now.far > far + 0.5 ? [wrote.join(' ')] : [])));
      }
      // a flag comes up inside of its step, and goes when the next one comes
      flags.forEach((flag, i) => {
        // it looks at the reader, also when the order turns
        flag.rotation.y = -all.rotation.y + win(LONG[now.way] - 5, LONG[now.way], now.far) * (now.loops ? 0 : 0.75);
        const until = (far[i + 1] ?? Infinity) - 2;
        const shown = mine && (which === 'all' || i > 2);
        size(flag, shown ? ease.back(win(far[i]! + 1.6, far[i]! + 3.2, now.far)) * (1 - win(until, until + 1.2, now.far)) * (i === flags.length - 1 ? 0.78 : 1.25) : 0);
      });
    }
  };
}
/** A plain box that stands on y = 0. Its front is made of the second paper. */
function carton(w: number, h: number, d: number) { const one = new BoxGeometry(w, h, d).translate(0, h / 2, 0); one.clearGroups(); one.addGroup(0, 24, 0); one.addGroup(24, 12, 0); return one; }

/** A bubble with words, that hangs above somebody. */
function bubble(to: Object3D, text: string, high: number, at: readonly [number, number, number], side: -1 | 1, color = '#ffffff') {
  const one = put(to, new Group(), at);
  const said = words(one, text, high, [0, high * 1.5, 0.05]);
  const [w, h] = [said.wide + high * 1.1, high * 2.1];
  said.position.x = side * (w / 2 - high * 0.9);
  const shape = oblong(w, h, high * 0.7);
  sheet(one, shape, color, [side * (w / 2 - high * 0.9), high * 1.5, 0], { thick: 0.12, lit: true });
  sheet(one, poly([[0, 0], [side * high * 0.9, high * 0.6], [side * high * 0.1, high * 0.7]]), color, [0, 0, 0], { thick: 0.12, lit: true });
  return one;
}

/** The customer, as a puppet with pins in its shoulders. */
function puppet(to: Object3D) {
  const all = put(to, new Group());
  for (const x of [-0.55, 0.55]) { sheet(all, oblong(0.62, 1.9, 0.2), '#3a2f63', [x, 0.95, -0.08]); sheet(all, oblong(0.95, 0.42, 0.2), '#22183f', [x + 0.1 * Math.sign(x), 0.2, 0.02]); }
  const coat = new Shape().moveTo(-1.25, 1.35).lineTo(1.25, 1.35).quadraticCurveTo(1.2, 3.2, 0.72, 3.75).lineTo(-0.72, 3.75).quadraticCurveTo(-1.2, 3.2, -1.25, 1.35).closePath();
  sheet(all, coat, '#ff7f50', [0, 0, 0.06]);
  for (const y of [2, 2.6, 3.2]) sheet(all, disc(0.1), '#fff1cf', [0, y, 0.1], { thick: 0.04, shadow: false });
  const arms = [-1, 1].map((side) => {
    const arm = put(all, new Group(), [side * 0.92, 3.35, side < 0 ? -0.1 : 0.2]);
    sheet(arm, oblong(0.52, 1.75, 0.26, -0.75), '#e8663a');
    sheet(arm, disc(0.3, 0, -1.72), '#8d5637', [0, 0, 0.02]);
    sheet(arm, disc(0.09), '#ffd34d', [0, 0, 0.05], { thick: 0.05, shadow: false });
    if (side > 0) sheet(arm, oblong(0.62, 0.95, 0.12, -2.05), '#1f2a44', [0, 0, 0.08], { edge: '#8fd0ff' });
    return arm;
  });
  const head = put(all, new Group(), [0, 4.55, 0.12]);
  sheet(head, disc(0.5, 0, 1.12), '#3a1d14', [0, 0, -0.16]);
  sheet(head, disc(1.12), '#3a1d14', [0, 0.1, -0.14]);
  sheet(head, disc(0.95), '#a0663f', [0, 0, 0]);
  const fringe = new Shape().absarc(0, 0, 0.98, 0.35, Math.PI - 0.35, false).quadraticCurveTo(-0.2, 0.62, 0.92, 0.34);
  sheet(head, fringe, '#3a1d14', [0, 0.04, 0.05], { thick: 0.05 });
  for (const x of [-0.34, 0.34]) sheet(head, disc(0.1), '#22120c', [x, 0.02, 0.05], { thick: 0.03, shadow: false });
  const smile = new Shape().moveTo(-0.34, 0.1).quadraticCurveTo(0, -0.24, 0.34, 0.1).quadraticCurveTo(0, -0.05, -0.34, 0.1);
  const mouth = sheet(head, smile, '#5b1a1c', [0, -0.42, 0.05], { thick: 0.03, shadow: false });
  return { all, arms, head, mouth };
}
export function customer(to: Object3D, { before, after }: Runs): Act {
  const { all, arms, head, mouth } = puppet(to);
  const why = `Why ${before.steps[5]!.writes[0]![1].replace(/^in /, '')}?`;
  const asks = bubble(all, why, 1.05, [1.2, 5.6, 0.2], 1);
  const again = bubble(all, why, 0.72, [-0.9, 6.0, 0.2], -1);
  const glad = bubble(all, `${after.steps[5]!.writes[0]![1]}!`.replace(/^./, (one) => one.toUpperCase()), 0.85, [-0.9, 6.0, 0.2], -1, '#d9f7e3');
  return (t, clock) => {
    const early = t < T.whole;
    const there = early ? ease.back(win(T.asks - 0.16, T.asks, t)) * (1 - win(T.back - 0.06, T.back + 0.06, t)) : ease.back(win(T.filled - 0.1, T.filled + 0.05, t)) * (1 - win(T.shuts, T.shuts + 0.1, t));
    size(all, there * (early ? 2.1 : 1.05));
    if (!all.visible) return;
    if (early) { all.position.set(-15, 0, 26); all.rotation.y = 0.16; }
    else { all.position.set(6.2, 0, -42.8); all.rotation.y = 0.62; }
    const happy = win(T.glad - 0.05, T.glad, t);
    const sad = early || (t > T.asked && t < T.glad - 0.05);
    const sway = Math.sin(clock * 2) * 0.05;
    arms[0]!.rotation.z = lerp(sad ? -0.85 : -0.14, -2.7 + Math.sin(clock * 7) * 0.2, happy) + sway;
    arms[1]!.rotation.z = lerp(sad ? 0.5 : 0.14, 2.7 - Math.sin(clock * 7) * 0.2, happy) - sway;
    head.rotation.z = Math.sin(clock * 1.4) * 0.06 + (sad ? 0.1 : 0);
    mouth.scale.y = sad ? -0.9 : 1.15;
    all.position.y = happy * Math.abs(Math.sin(clock * 6)) * 0.6;
    size(asks, early ? ease.back(win(T.asks, T.asks + 0.08, t)) : 0);
    size(again, early ? 0 : ease.back(win(T.asked, T.asked + 0.06, t)) * (1 - win(T.trace + 0.05, T.trace + 0.12, t)));
    size(glad, ease.back(win(T.glad, T.glad + 0.05, t)));
  };
}

/** The AI. It floats, digs in the heap, and later it brings the code of each box and lets it fall in. */
export function helper(to: Object3D): Act {
  const all = put(to, new Group());
  for (const side of [-1, 1]) sheet(all, disc(0.42), '#ff9a3d', [side * 1.5, 0, -0.1]);
  stick(all, 0.7, [0, 1.05, -0.05], 0.06, '#d8d2c2');
  const tip = sheet(all, disc(0.22), '#ffd34d', [0, 1.85, 0]);
  sheet(all, oblong(3, 2.3, 1), '#fffdf6', [0, 0, 0]);
  sheet(all, oblong(2.35, 1.35, 0.6), '#16233f', [0, 0, 0.08], { thick: 0.08, edge: '#16233f' });
  const eyes = [-0.5, 0.5].map((x) => sheet(all, oblong(0.32, 0.6, 0.16), '#7cd0ff', [x, 0, 0.12], { thick: 0.04, shadow: false, edge: '#7cd0ff' }));
  const what = put(all, new Group(), [0, 1.6, 0.2]);
  sheet(what, disc(0.95, 0, 1.0), '#e0424a');
  words(what, '?', 1.5, [0, 0.98, 0.03], { color: '#ffffff' });
  const { all: code, show } = card(to);
  const hands = [-1, 1].map((side) => sheet(code, disc(0.5), '#ff9a3d', [side * 2.6, 2.45, 0.12]));
  return (t, clock) => {
    const early = t < T.whole;
    const there = early ? ease.back(win(T.torn - 0.24, T.torn - 0.1, t)) * (1 - win(T.back - 0.06, T.back + 0.06, t)) : ease.back(win(T.fills - 0.12, T.fills, t)) * (1 - ease.inOut(win(T.filled + 0.06, T.filled + 0.2, t)));
    size(all, there * (early ? 2 : 1.35));
    const lost = early ? win(T.digs, T.digs + 0.1, t) : 0;
    size(what, lost * (0.9 + Math.sin(clock * 3) * 0.08));
    size(code, 0);
    if (early) {
      all.position.set(lerp(3, 7.5, lost) + Math.sin(clock * 0.8) * 2.4, lerp(13, 18.5, lost) + Math.sin(clock * 2.1) * 0.8, 6);
      all.rotation.set(-0.25, 0, Math.sin(clock * 2.4) * 0.16 * lost);
    } else {
      const n = BUILDS.findIndex((id) => t < builtAt(id));
      const [last, next] = [houseOf(BUILDS[n < 0 ? BUILDS.length - 1 : Math.max(0, n - 1)]!), houseOf(BUILDS[n < 0 ? BUILDS.length - 1 : n]!)];
      const [from, until] = [n > 0 ? builtAt(last.id) : T.fills - 0.12, builtAt(next.id)];
      const falls = until - 0.07;
      const goes = ease.inOut(win(from, lerp(from, falls, 0.62), t));
      const [x, z, bob] = [lerp(last.x, next.x, goes), lerp(last.z, next.z, goes), Math.sin(clock * 2.1) * 0.2];
      all.position.set(x, 14.1 + bob, z - 0.6);
      all.rotation.set(-0.3, 0, lerp(0, (last.x - next.x) * 0.02, Math.sin(Math.PI * goes)));
      if (n >= 0) {
        // it holds the card in front of the box, long enough to read it, and lets go
        show(next.id);
        const u = win(falls, until, t);
        size(code, ease.back(win(from + 0.01, Math.min(from + 0.09, falls), t)) * there * lerp(1, 0.3, ease.inOut(u)));
        code.position.set(x, lerp(10 + bob, next.high + 0.3, u * u), z + 0.4);
        code.rotation.set(lerp(-0.3, -Math.PI / 2, u), 0, 0);
        hands.forEach((hand) => { hand.visible = u === 0; });
      }
    }
    eyes.forEach((eye) => { eye.scale.y = Math.abs(((clock * 0.31) % 1) - 0.5) < 0.018 ? 0.15 : 1; });
    tip.scale.setScalar(1 + Math.sin(clock * 5) * 0.12);
  };
}
