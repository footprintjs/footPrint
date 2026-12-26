/** The flowchart: it stands first, gets its small pieces of code, runs, is walked back, and one box of it changes. */
import { Group, type Mesh, type TubeGeometry } from 'three';
import type { Run, Step } from '../../order/record.ts';
import { boxOf, colour, fade, glow, matter, put, slab, solid, tube, words, type V } from '../../film/look.ts';
import { ease, lerp, win } from '../../film/math.ts';
import { CHANGE, CODE, LAST_X, SCANS, backAt, filledAt, placeOf, reaches, risesAt } from '../plan.ts';
import { T, type Runs } from '../script.ts';
import { FACING, pop, size, type Act } from './stage.ts';

const [STANDARD, TIER, OTHER] = [4, 1, 6];
const JOINS = [[0, 1], [1, 2], [2, 3], [3, 4], [3, 6], [4, 5], [6, 5]] as const;

export function flow(to: Group, { before, after }: Runs): Act {
  const onWay = new Set(before.why.flatMap(({ from, to: cause }) => [from, cause]));
  // the branch the first run did not take is in the record of the second
  const boxes = [...before.steps, after.steps[STANDARD]!].map(({ id, stage, name: text }, box) => {
    const { role, fork, round } = boxOf(stage);
    const { x, z } = placeOf(box);
    const one = put(to, new Group(), [x, 0, z]);
    const face = put(one, new Group(), [0, 0.45, 0]);
    face.rotation.x = -Math.PI / 2;
    const paint = matter(role, { transparent: true });
    solid(face, slab(fork ? 3.7 : 3.05, 2.05, 0.39, { fork, round }), paint);
    const rim = glow('gold', 0.6);
    solid(face, slab(fork ? 3.84 : 3.19, 2.19, 0.09, { fork, round: round + 0.06 }), rim, [0, 0, -0.34], false);
    const name = words(face, text, 0.36, [0, 0.42, 0.012], { from: 'middle' });
    const code = words(face, CODE[stage]!, Math.min(0.28, 4.6 / CODE[stage]!.length), [0, -0.42, 0.012], { role: 'blue', mono: true, weight: 650, from: 'middle' });
    // the piece on its way from the helper to the box
    const piece = put(to, new Group());
    const small = words(piece, CODE[stage]!, 0.32, [0, 0, 0.012], { role: 'ink', mono: true, weight: 700, from: 'middle' });
    solid(piece, slab(small.wide + 0.5, 0.8, 0.08, { round: 0.12 }), matter('paper', { roughness: 0.8, metalness: 0 }));
    return { box, one, x, z, paint, role, rim, name, code, piece, way: onWay.has(id) };
  });
  const joins = JOINS.map(([a, b]) => {
    const [from, on] = [placeOf(a), placeOf(b)];
    const [out, into] = [a === 3 ? 1.85 : 1.55, b === 3 ? 1.85 : 1.55];
    const middle = lerp(from.x + out, on.x - into, 0.5);
    const path: readonly V[] = from.z === on.z ? [[from.x + out, 0.16, from.z], [on.x - into, 0.16, on.z]] : [[from.x + out - 0.3, 0.16, lerp(from.z, on.z, 0.1)], [middle, 0.16, lerp(from.z, on.z, 0.5)], [on.x - into + 0.3, 0.16, lerp(from.z, on.z, 0.9)]];
    const paint = glow('line', 0.6);
    return { paint, line: solid(to, tube(path, 0.05, 16), paint, [0, 0, 0], false) as Mesh<TubeGeometry>, at: Math.max(risesAt(a), risesAt(b)) + 0.1, over: [a, b].find((box) => box === STANDARD || box === OTHER) };
  });
  const sets = [cards(to, before, (box) => reaches('before', box), T.rerun - 0.3, onWay), cards(to, after, (box) => reaches('after', box), T.piles - 0.2)];
  const opened = change(to);

  /** How much of a branch is out of use: after the fork, the one that was not taken. */
  const unused = (box: number, t: number) => {
    const reset = 1 - win(T.fix, T.fix + 0.5, t);
    if (box === OTHER) return win(reaches('before', STANDARD) - 0.4, reaches('before', STANDARD), t) * reset;
    return box === STANDARD ? win(reaches('after', OTHER) - 0.4, reaches('after', OTHER), t) : 0;
  };
  return (t) => {
    const leaves = win(T.rise + 0.5, T.rise + 1.8, t);
    const reset = 1 - win(T.fix, T.fix + 0.5, t);
    const back = win(T.trace, T.trace + 0.5, t) * reset;
    for (const { box, one, x, z, paint, role, rim, name, code, piece, way } of boxes) {
      const up = win(risesAt(box), risesAt(box) + 0.55, t);
      one.visible = up > 0.01 && leaves < 0.99;
      const full = win(filledAt(box) + 0.42, filledAt(box) + 0.62, t);
      const press = Math.sin(Math.PI * win(filledAt(box) + 0.42, filledAt(box) + 0.72, t));
      one.scale.setScalar(Math.max(0.001, ease.back(up)));
      const wave = Math.sin(Math.PI * win(T.first + x * 0.03, T.first + x * 0.03 + 0.5, t)); // its first moment on the table
      one.position.y = -leaves * 5 - press * 0.12 + wave * 0.7;
      const first = box === OTHER ? 0 : win(reaches('before', box) - 0.1, reaches('before', box) + 0.1, t) * reset;
      const second = box === STANDARD ? 0 : win(reaches('after', box) - 0.1, reaches('after', box) + 0.1, t);
      const stood = Math.max(first, second);
      const green = way ? win(backAt(x) - 0.08, backAt(x) + 0.12, t) * reset : 0;
      const quiet = Math.max(unused(box, t) * 0.68, way || box === OTHER ? 0 : back * 0.65);
      // the light of a helper that reads the flow goes over it once
      const seen = SCANS.reduce((most, at) => Math.max(most, Math.sin(Math.PI * win(at + (x / LAST_X) * 0.4 - 0.05, at + (x / LAST_X) * 0.4 + 0.3, t))), 0);
      const changed = box === TIER ? Math.sin(Math.PI * win(T.shut, T.shut + 0.6, t)) : 0;
      rim.color.copy(colour.line).lerp(colour.gold, stood).lerp(colour.green, Math.max(green, changed));
      rim.emissive = rim.color;
      rim.emissiveIntensity = 0.6 + press * 1.2 + (seen + wave) * 1.6 + changed * 1.4;
      rim.opacity = 1 - quiet;
      paint.color.copy(colour.slot).lerp(colour[role], Math.max(full, seen * 0.45)); // as pale as paper while it is empty
      paint.opacity = 1 - quiet;
      fade(name, 1 - quiet);
      fade(code, full * (1 - stood * 0.92) * (1 - quiet));
      const flown = win(filledAt(box), filledAt(box) + 0.45, t);
      piece.visible = flown > 0 && full < 1;
      piece.position.set(x, lerp(3.1, 0.55, ease.inOut(flown)), lerp(z - 0.9, z + 0.4, flown));
      piece.rotation.x = lerp(FACING, -Math.PI / 2, flown);
      piece.scale.setScalar(Math.max(0.001, ease.back(win(0, 0.3, flown)) * (1 - full)));
    }
    for (const { line, paint, at, over } of joins) {
      const drawn = win(at, at + 0.35, t);
      line.visible = drawn > 0.01 && leaves < 0.3;
      line.geometry.setDrawRange(0, Math.ceil(16 * drawn) * 48);
      paint.opacity = (1 - win(0, 0.3, leaves)) * (1 - win(T.walk, T.walk + 0.6, t) * 0.45) * (over === undefined ? 1 : 1 - unused(over, t) * 0.7);
    }
    for (const step of sets.flat()) step(t, leaves, back);
    opened(t);
  };
}

/** What each step leaves behind: what it read, and what it wrote. The fork's card has what the fork said of its rule. */
function cards(to: Group, run: Run, reached: (box: number) => number, until: number, way?: ReadonlySet<string>) {
  const rows = ({ id, reads, writes }: Step) => [
    ...reads.map(([key]) => [`read ${key}`, 'read'] as const),
    ...writes.map(([key, value]) => [`${key} = ${value}`, 'ink'] as const),
    ...(id === run.fork.id ? [[run.fork.matched ? `rule: ${run.fork.rule}` : 'no rule matched', 'wrote'] as const] : []),
  ];
  return run.steps.map((step, box) => {
    const { x } = placeOf(box);
    const on = reached(box === STANDARD && step.stage === 'express' ? OTHER : box);
    const card = put(to, new Group(), [x, 0.8, 3.5]);
    card.rotation.x = FACING;
    const sheet = matter('paper', { transparent: true, roughness: 0.75, metalness: 0 });
    solid(card, slab(3.7, 1.75, 0.1, { round: 0.16 }), sheet);
    const edge = way?.has(step.id) ? solid(card, slab(3.88, 1.93, 0.06, { round: 0.22 }), glow('green', 0.6), [0, 0, -0.05], false) : undefined;
    const prints = [words(card, step.id, 0.28, [-1.65, 0.52, 0.02], { role: 'wrote', mono: true, weight: 700 }), ...rows(step).map(([text, role], r) => words(card, text, Math.min(0.36, 6 / text.length), [-1.65, 0.02 - r * 0.5, 0.02], { role, weight: 700 }))];
    return (t: number, leaves: number, back: number) => {
      const quiet = way && !edge ? back * 0.65 : 0;
      const kept = pop(t, on + 0.15, until) * (1 - leaves);
      size(card, kept);
      card.position.z = lerp(1, 3.5, Math.min(1, kept));
      sheet.opacity = 1 - quiet;
      for (const print of prints) fade(print, 1 - quiet);
      if (edge) fade(edge, win(backAt(x) - 0.08, backAt(x) + 0.12, t));
    };
  });
}

/** The one step that is opened: its line comes out of the box, one sign of it changes, and it goes back in. */
function change(to: Group): (t: number) => void {
  const sheet = put(to, new Group());
  const HIGH = 0.52;
  const [start, sign, end] = CHANGE.before.split(/ (>) /) as [string, string, string];
  const now = CHANGE.after.slice(start.length + 1, -end.length - 1);
  const type = { mono: true, weight: 700 } as const;
  const wide = HIGH * 0.6 * (CHANGE.after.length + 0.5);
  const left = words(sheet, start, HIGH, [-wide / 2, 0, 0.012], { ...type, role: 'ink' });
  const at = -wide / 2 + left.wide + HIGH * 0.5;
  const fresh = words(sheet, now, HIGH, [at, 0, 0.03], { ...type, role: 'read' });
  const old = words(sheet, sign, HIGH, [at + fresh.wide / 2, 0, 0.03], { ...type, role: 'wrote', from: 'middle' });
  words(sheet, end, HIGH, [at + fresh.wide + HIGH * 0.5, 0, 0.012], { ...type, role: 'ink' });
  solid(sheet, slab(wide + 0.7, 1.25, 0.1, { round: 0.16 }), matter('paper', { roughness: 0.8, metalness: 0 }));
  const mark = glow('green', 0.5);
  solid(sheet, slab(fresh.wide + 0.2, 0.86, 0.04, { round: 0.12 }), mark, [at + fresh.wide / 2, 0, 0.022], false);
  const { x } = placeOf(TIER);
  return (t) => {
    const out = ease.inOut(win(T.open, T.open + 0.5, t)) * (1 - ease.inOut(win(T.shut - 0.4, T.shut, t)));
    size(sheet, out);
    sheet.position.set(x, lerp(0.5, 2.5, out), lerp(0, -0.6, out));
    sheet.rotation.x = lerp(-Math.PI / 2, FACING, out);
    const turned = win(T.fix + 0.1, T.fix + 0.3, t);
    fade(old, 1 - turned);
    fade(fresh, turned);
    mark.opacity = turned * 0.45;
    mark.visible = turned > 0.01;
  };
}
