/** The flow, drawn before there is any code. Then each box gets its small piece, and a card of what it did when the run steps on it. */
import { Group, type Mesh, type TubeGeometry } from 'three';
import type { Run } from '../../order/record.ts';
import { colour, fade, glow, matter, put, slab, solid, tube, words, type V } from '../../film/look.ts';
import { ease, lerp, win } from '../../film/math.ts';
import { CODE, backAt, filledAt, placeOf, risesAt } from '../plan.ts';
import { T } from '../script.ts';
import { FACING, reaches, type Act } from './stage.ts';

/** The branch the run did not take. It is not in the record, so its name comes from the chart. */
const OTHER = { box: 6, stage: 'express', name: 'Express' } as const;
const JOINS = [[0, 1], [1, 2], [2, 3], [3, 4], [3, 6], [4, 5], [6, 5]] as const;

export function flow(to: Group, run: Run): Act {
  const boxes = [...run.steps.map(({ stage, name }, box) => ({ box, stage, name })), OTHER].map(({ box, stage, name: text }) => {
    const fork = stage === 'pick';
    const { x, z } = placeOf(box);
    const one = put(to, new Group(), [x, 0, z]);
    const face = put(one, new Group(), [0, 0.45, 0]);
    face.rotation.x = -Math.PI / 2;
    const paint = matter('tile', { transparent: true });
    solid(face, slab(fork ? 3.7 : 3.05, 2.05, 0.39, { fork }), paint);
    const rim = glow('gold', 0.6);
    solid(face, slab(fork ? 3.84 : 3.19, 2.19, 0.09, { fork, round: 0.28 }), rim, [0, 0, -0.34], false);
    const name = words(face, text, 0.36, [0, 0.42, 0.012], { from: 'middle' });
    const code = words(face, CODE[stage]!, Math.min(0.28, 4.6 / CODE[stage]!.length), [0, -0.42, 0.012], { role: 'blue', mono: true, weight: 650, from: 'middle' });
    // the piece on its way from the helper to the box
    const piece = put(to, new Group());
    const small = words(piece, CODE[stage]!, 0.32, [0, 0, 0.012], { role: 'ink', mono: true, weight: 700, from: 'middle' });
    solid(piece, slab(small.wide + 0.5, 0.8, 0.08, { round: 0.12 }), matter('paper', { roughness: 0.8, metalness: 0 }));
    return { box, one, x, z, paint, rim, name, code, piece };
  });
  const joins = JOINS.map(([a, b]) => {
    const [from, on] = [placeOf(a), placeOf(b)];
    const out = a === 3 ? 1.85 : 1.55;
    const into = b === 3 ? 1.85 : 1.55;
    const middle = lerp(from.x + out, on.x - into, 0.5);
    const path: readonly V[] = from.z === on.z ? [[from.x + out, 0.16, from.z], [on.x - into, 0.16, on.z]] : [[from.x + out - 0.3, 0.16, lerp(from.z, on.z, 0.1)], [middle, 0.16, lerp(from.z, on.z, 0.5)], [on.x - into + 0.3, 0.16, lerp(from.z, on.z, 0.9)]];
    const paint = glow('line', 0.6);
    return { paint, line: solid(to, tube(path, 0.05, 16), paint, [0, 0, 0], false) as Mesh<TubeGeometry>, at: Math.max(risesAt(a), risesAt(b)) + 0.1, taken: a !== 6 && b !== 6 };
  });
  const steps = cards(to, run);

  return (t) => {
    const leaves = win(T.rise + 0.5, T.rise + 1.8, t);
    const back = win(T.back + 0.6, T.back + 1.2, t);
    for (const { box, one, x, z, paint, rim, name, code, piece } of boxes) {
      const up = win(risesAt(box), risesAt(box) + 0.55, t);
      one.visible = up > 0.01 && leaves < 0.99;
      const step = steps[box];
      const full = win(filledAt(box) + 0.42, filledAt(box) + 0.62, t);
      const press = Math.sin(Math.PI * win(filledAt(box) + 0.42, filledAt(box) + 0.72, t));
      one.scale.setScalar(Math.max(0.001, ease.back(up)));
      one.position.y = -leaves * 5 - press * 0.12;
      const stood = step ? win(step.on - 0.1, step.on + 0.1, t) : 0;
      const green = step?.way ? win(backAt(x) - 0.08, backAt(x) + 0.12, t) : 0;
      // the branch not taken goes quiet at the fork, and what had no part in the result when the walk back begins
      const quiet = step ? (step.way ? 0 : back * 0.65) : win(reaches(4) - 0.4, reaches(4), t) * 0.68;
      rim.color.copy(colour.line).lerp(colour.gold, stood).lerp(colour.green, green);
      rim.emissive = rim.color;
      rim.emissiveIntensity = 0.6 + press * 1.2;
      rim.opacity = 1 - quiet;
      paint.color.copy(colour.slot).lerp(colour.tile, full); // dark while it is empty
      paint.opacity = 1 - quiet;
      fade(name, 1 - quiet);
      fade(code, full * (1 - stood * 0.92) * (1 - quiet));
      const flown = win(filledAt(box), filledAt(box) + 0.45, t);
      piece.visible = flown > 0 && full < 1;
      piece.position.set(x, lerp(3.1, 0.55, ease.inOut(flown)), lerp(z - 0.9, z + 0.4, flown));
      piece.rotation.x = lerp(FACING, -Math.PI / 2, flown);
      piece.scale.setScalar(Math.max(0.001, ease.back(win(0, 0.3, flown)) * (1 - full)));
    }
    for (const { line, paint, at, taken } of joins) {
      const drawn = win(at, at + 0.35, t);
      line.visible = drawn > 0.01 && leaves < 0.3;
      line.geometry.setDrawRange(0, Math.ceil(16 * drawn) * 48);
      paint.opacity = (1 - win(0, 0.3, leaves)) * (taken ? 1 - win(T.walk, T.walk + 0.6, t) * 0.55 : 1 - win(reaches(4) - 0.4, reaches(4), t) * 0.75);
    }
    for (const step of steps) step.draw(t, leaves, back);
  };
}

/** What each step leaves behind: what it read, and what it wrote. The fork's card has what the fork said of its rule. */
function cards(to: Group, run: Run) {
  const onWay = new Set(run.why.flatMap(({ from, to: cause }) => [from, cause]));
  return run.steps.map((step, box) => {
    const { x } = placeOf(box);
    const card = put(to, new Group(), [x, 0.8, 3.5]);
    card.rotation.x = FACING;
    const sheet = matter('paper', { transparent: true, roughness: 0.75, metalness: 0 });
    solid(card, slab(3.7, 1.75, 0.1, { round: 0.16 }), sheet);
    const edge = glow('green', 0.6);
    solid(card, slab(3.88, 1.93, 0.06, { round: 0.22 }), edge, [0, 0, -0.05], false);
    const rows = [
      ...step.reads.map(([key]) => [`read ${key}`, 'read'] as const),
      ...step.writes.map(([key, value]) => [`${key} = ${value}`, 'ink'] as const),
      ...(step.id === run.fork.id ? [['no rule matched', 'wrote'] as const] : []),
    ];
    const prints = [words(card, step.id, 0.28, [-1.65, 0.52, 0.02], { role: 'wrote', mono: true, weight: 700 }), ...rows.map(([text, role], r) => words(card, text, 0.36, [-1.65, 0.02 - r * 0.5, 0.02], { role, weight: 700 }))];
    const [way, on] = [onWay.has(step.id), reaches(box)];
    const draw = (t: number, leaves: number, back: number) => {
      const quiet = way ? 0 : back * 0.65;
      const kept = ease.back(win(on + 0.15, on + 0.45, t)) * (1 - leaves);
      card.visible = kept > 0.01;
      card.scale.setScalar(Math.max(0.001, kept));
      card.position.z = lerp(1, 3.5, Math.min(1, kept));
      sheet.opacity = 1 - quiet;
      for (const print of prints) fade(print, 1 - quiet);
      edge.opacity = way ? win(backAt(x) - 0.08, backAt(x) + 0.12, t) : 0;
      edge.visible = edge.opacity > 0.01;
    };
    return { way, on, draw };
  });
}
