/** What is kept: the state behind the chart, the log in front of it, and how a value gets there from a step. */
import { Group, Mesh, Vector3, type TubeGeometry } from 'three';
import type { Run, Step } from '../../order/record.ts';
import { AT, LOG_Z, PLACE, STATE_Z, TIMES, standing } from '../script.ts';
import { ease, lerp, win } from '../../film/math.ts';
import { colour, fade, glow, matter, put, slab, solid, tube, words, type V } from '../../film/look.ts';
import { BACK } from './chart.ts';

const LEAN = 0.42;
const CARD = [3.7, 2.35] as const;

/** The lines of a card, as the run recorded them. */
function lines(step: Step, run: Run) {
  const fork = step.id === run.fork.id;
  return [
    ...step.reads.map(([key]) => ({ say: `read ${key}`, role: 'read' as const })),
    ...step.writes.map(([key, value]) => ({ say: `${key} = ${value}`, role: 'ink' as const })),
    ...(fork ? [{ say: 'wrote nothing', role: 'soft' as const }] : []), // the rule is kept by a listener, not here
  ];
}

export function ledger(to: Group, run: Run) {
  const acts: readonly ((at: number, clock: number) => void)[] = [state(to, run), log(to, run), threads(to, run), reads(to, run)];
  return (at: number, clock: number) => { for (const act of acts) act(at, clock); };
}

/** The state: a slot for each key, in line with the step that writes it. */
function state(to: Group, run: Run) {
  const rail = put(to, new Group(), [0, 0.02, STATE_Z]);
  rail.rotation.x = -Math.PI / 2;
  const base = matter('slot', { transparent: true });
  const plate = solid(rail, slab(25.4, 1.75, 0.12, { round: 0.3 }), base, [10.5, 0, 0.1], true);
  const title = words(rail, 'State', 0.42, [-4.15, 0, 0.14], { role: 'dim', weight: 700 });
  const slots = run.steps.filter(({ writes }) => writes.length).map((step) => {
    const [key, value] = step.writes[0]!;
    const cell = put(rail, new Group(), [PLACE[step.stage]![0], 0, 0.12]);
    const well = glow('tile', 0.05);
    solid(cell, slab(3.3, 1.25, 0.1), well, [0, 0, 0.06], false);
    const name = words(cell, key, 0.25, [-1.48, 0.33, 0.08], { role: 'dim', mono: true, weight: 500 });
    const says = words(cell, value, 0.4, [-1.48, -0.2, 0.08], { weight: 700 });
    return { step, well, name, says, times: TIMES[step.stage]!, order: run.steps.indexOf(step) };
  });
  return (at: number) => {
    // it steps aside while the log is walked back
    const here = win(1.15, 1.45, at) * (1 - win(AT.why - 0.85, AT.why - 0.7, at) * (1 - win(AT.back - 0.8, AT.back - 0.6, at)));
    rail.visible = here > 0.01;
    base.opacity = here;
    plate.scale.x = Math.max(0.001, ease.out(here));
    fade(title, here);
    const back = standing(at);
    for (const { well, name, says, times, order } of slots) {
      const kept = win(times.keeps + 0.08, times.keeps + 0.14, at);
      const gone = order > 1 ? back : 0; // the state after step 2 holds what steps 1 and 2 wrote
      const much = kept * (1 - gone);
      const flash = kept * (1 - win(times.keeps + 0.2, times.keeps + 0.5, at));
      well.color.copy(colour.tile).lerp(colour.gold, flash);
      well.emissive = well.color;
      well.emissiveIntensity = 0.05 + flash * 0.4;
      well.opacity = here * (0.35 + 0.65 * much);
      fade(name, here * (0.45 + 0.55 * much));
      fade(says, much * here);
      const ink = win(0.25, 0.45, flash); // at once, or the words are as light as the gold for a while
      says.material.color.copy(colour.words).lerp(colour.onGold, ink);
      name.material.color.copy(colour.dim).lerp(colour.onGold, ink);
      says.position.z = 0.08 + (1 - ease.out(kept)) * 1.2;
    }
  };
}

/** The log: one card for each step, in the order they were kept. A value waits in a tray over its box, then goes to both. */
function log(to: Group, run: Run) {
  const rail = put(to, new Group(), [0, 0.02, LOG_Z]);
  rail.rotation.x = -Math.PI / 2;
  const base = matter('slot', { transparent: true });
  const plate = solid(rail, slab(25.4, 2.9, 0.12, { round: 0.3 }), base, [10.5, 0, 0.1]);
  const title = words(rail, 'Record', 0.42, [-4.15, 0, 0.14], { role: 'dim', weight: 700 });
  const cards = run.steps.map((step, order) => {
    const [x, z] = PLACE[step.stage]!;
    const times = TIMES[step.stage]!;
    const card = put(to, new Group());
    const paper = matter('paper', { transparent: true, roughness: 0.75, metalness: 0 });
    solid(card, slab(CARD[0], CARD[1], 0.1, { round: 0.16 }), paper);
    const reached = BACK[step.stage]; // the note is not on the way back
    const edge = reached === undefined ? undefined : solid(card, slab(CARD[0] + 0.2, CARD[1] + 0.2, 0.06, { round: 0.22 }), glow('green', 0.6), [0, 0, -0.05], false);
    const prints = [
      words(card, step.id, 0.32, [-1.65, 0.8, 0.02], { role: 'wrote', mono: true, weight: 700 }),
      ...lines(step, run).map(({ say, role }, i) => words(card, say, 0.35, [-1.65, 0.22 - i * 0.52, 0.02], { role, weight: 700 })),
    ];

    // the value, while the step still works
    const [written] = step.writes;
    const tray = put(to, new Group(), [x, 1.75, z + 0.9]);
    tray.rotation.x = -0.95;
    const print = written && words(tray, `${written[0]} = ${written[1]}`, 0.36, [0, 0, 0.1], { role: 'onGold', weight: 700, from: 'middle' });
    const chip = glow('gold', 0.3);
    if (print) solid(tray, slab(print.wide + 0.5, 0.72, 0.14, { round: 0.2 }), chip, [0, 0, 0.08]);
    const pan = glow('line', 0.25);
    if (print) solid(tray, slab(print.wide + 1, 1.15, 0.08, { round: 0.3 }), pan, [0, 0, -0.1]);
    return { order, x, z, times, card, paper, reached, edge, prints, tray, print, chip, pan };
  });

  // the frame that is moved along the log to stand at a step again
  const frame = put(to, new Group());
  const ring = glow('blue', 0.8);
  for (const [w, h, x, y] of [[4.3, 0.12, 0, 1.42], [4.3, 0.12, 0, -1.42], [0.12, 2.96, 2.15, 0], [0.12, 2.96, -2.15, 0]] as const) solid(frame, slab(w, h, 0.1, { round: 0.05 }), ring, [x, y, 0.1], false);
  frame.rotation.x = -Math.PI / 2 + LEAN;

  const gap = put(to, new Group(), [-0.2, 1.9, LOG_Z + 1.35]);
  gap.rotation.x = -0.95;
  const stops = words(gap, `also used ${run.gaps[0]!.used}: stops here`, 0.3, [0, 0, 0.03], { role: 'onGold', weight: 700, from: 'middle' });
  solid(gap, slab(stops.wide + 0.5, 0.62, 0.12, { round: 0.2 }), glow('warn', 0.35));

  return (at: number) => {
    const here = win(1.25, 1.55, at);
    rail.visible = here > 0.01;
    base.opacity = here;
    plate.scale.x = Math.max(0.001, ease.out(here));
    fade(title, here);
    const away = win(AT.back - 0.75, AT.back - 0.5, at);
    const back = standing(at);
    for (const { order, x, z, times, card, paper, reached, edge, prints, tray, print, chip, pan } of cards) {
      const waits = print ? ease.back(win(times.writes, times.writes + 0.1, at)) : 0;
      const gone = win(times.keeps - 0.02, times.keeps + 0.05, at);
      tray.visible = waits > 0.01 && gone < 0.99;
      tray.scale.setScalar(Math.max(0.001, waits));
      chip.opacity = 1 - gone;
      pan.opacity = 0.85 * (1 - gone);
      if (print) fade(print, 1 - gone);

      const lands = win(times.keeps - 0.02, times.keeps + 0.12, at);
      card.visible = lands > 0.01;
      const u = ease.inOut(lands);
      card.position.set(x, lerp(1.6, 0.62, u) + Math.sin(Math.PI * u) * 1.1, lerp(z + 0.9, LOG_Z, u));
      card.rotation.x = -Math.PI / 2 + LEAN;
      card.scale.setScalar(lerp(0.25, 1, u));
      if (edge) fade(edge, win(reached! - 0.03, reached! + 0.03, at) * (1 - away));
      // quiet: the note, and what came after the step we stand at, which has not happened yet
      const quiet = Math.max(reached === undefined ? win(AT.why - 0.6, AT.why - 0.4, at) * (1 - away) * 0.72 : 0, order > 1 ? back * 0.8 : 0);
      card.position.y -= quiet * 0.35;
      paper.opacity = 1 - quiet;
      for (const one of prints) fade(one, 1 - quiet);
    }
    const slid = win(AT.back - 0.5, AT.back - 0.12, at);
    frame.visible = back > 0.01 || (at > AT.back - 0.62 && at < AT.back);
    ring.opacity = win(AT.back - 0.62, AT.back - 0.52, at) * (1 - win(AT.built - 0.7, AT.built - 0.5, at));
    frame.position.set(lerp(PLACE.day![0], PLACE.tier![0], ease.inOut(slid)), 0.66, LOG_Z);
    const says = ease.back(win(AT.left - 0.4, AT.left - 0.25, at)) * (1 - away);
    gap.visible = says > 0.01;
    gap.scale.setScalar(Math.max(0.001, says));
  };
}

/** The walk back: a thread over the log for each join, with what joins them. */
function threads(to: Group, run: Run) {
  const all = run.why.map(({ from, to: cause, key }) => {
    const [a, b] = [from, cause].map((id) => run.steps.find((step) => step.id === id)!.stage) as [string, string];
    const [x0, x1] = [PLACE[a]![0] - 0.5, PLACE[b]![0] + 0.5];
    const high = 1.7 + Math.abs(x0 - x1) * 0.13;
    const z = LOG_Z - 0.95;
    const material = glow('green', 0.75);
    const line = solid(to, tube([[x0, 1.05, z], [lerp(x0, x1, 0.2), high, z], [lerp(x0, x1, 0.8), high, z], [x1, 1.05, z]], 0.075, 40), material, [0, 0, 0], false) as Mesh<TubeGeometry>;
    const label = put(to, new Group(), [(x0 + x1) / 2, high + 0.35, z]);
    label.rotation.x = -0.95;
    const print = words(label, key, 0.3, [0, 0, 0.03], { role: 'onGold', weight: 700, from: 'middle' });
    solid(label, slab(print.wide + 0.44, 0.56, 0.1, { round: 0.2 }), glow('green', 0.3), [0, 0, 0], false);
    return { line, material, label, from: BACK[a]!, until: BACK[b]! };
  });
  return (at: number) => {
    const here = 1 - win(AT.back - 0.75, AT.back - 0.5, at);
    for (const { line, material, label, from, until } of all) {
      const drawn = win(from + 0.02, until, at);
      line.visible = drawn > 0.01 && here > 0.01;
      line.geometry.setDrawRange(0, Math.floor(40 * drawn) * 8 * 6);
      material.opacity = here;
      const much = ease.back(win(until - 0.06, until + 0.02, at)) * here;
      label.visible = much > 0.01;
      label.scale.setScalar(Math.max(0.001, much));
    }
  };
}

/** A read: a thread of light from the state to the step that asks. */
function reads(to: Group, run: Run) {
  const all = run.steps.flatMap((step) => step.reads.map(([key]) => {
    const writer = run.steps.find(({ writes }) => writes.some(([name]) => name === key))!;
    const [x0, x1] = [PLACE[writer.stage]![0], PLACE[step.stage]![0] - 0.2];
    const points: V[] = [[x0, 0.3, STATE_Z + 0.5], [lerp(x0, x1, 0.3), 1.9, STATE_Z + 1.1], [lerp(x0, x1, 0.85), 1.9, -2], [x1, 0.75, -1]];
    const material = glow('blue', 0.8);
    const line = solid(to, tube(points, 0.07, 40), material, [0, 0, 0], false) as Mesh<TubeGeometry>;
    const bead = solid(to, tube([[-0.14, 0, 0], [0.14, 0, 0]], 0.16, 4), glow('blue', 1), [0, 0, 0], false);
    const path = points.map((p) => new Vector3(...p));
    return { line, material, bead, path, on: TIMES[step.stage]!.on };
  }));
  return (at: number) => {
    for (const { line, material, bead, path, on } of all) {
      const drawn = win(on + 0.02, on + 0.12, at);
      const here = 1 - win(on + 0.75, on + 0.95, at);
      line.visible = drawn > 0.01 && here > 0.01;
      line.geometry.setDrawRange(0, Math.floor(40 * drawn) * 8 * 6);
      material.opacity = here * 0.9;
      const u = win(on + 0.06, on + 0.2, at);
      bead.visible = u > 0.01 && u < 0.99;
      if (!bead.visible) continue;
      const i = Math.min(2, Math.floor(u * 3));
      bead.position.lerpVectors(path[i]!, path[i + 1]!, u * 3 - i);
    }
  };
}
