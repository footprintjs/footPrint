/** What stands around the table: the listener, the question at the fork, the result, and what is built on the record. */
import { Group, Mesh, type TubeGeometry } from 'three';
import type { Run } from '../../order/record.ts';
import { AT, LOG_Z, OTHERS, PLACE, STATE_Z, TIMES } from '../script.ts';
import { ease, lerp, win } from '../../film/math.ts';
import { fade, glow, matter, put, slab, solid, tube, words } from '../../film/look.ts';

const FACING = -0.72;

export function around(to: Group, run: Run) {
  const acts = [listener(to, run), gate(to, run), result(to, run), built(to)];
  return (at: number, clock: number) => { for (const act of acts) act(at, clock); };
}

const wrap = (text: string, most: number) => text.split(' ').reduce<string[]>((rows, word) => {
  const row = rows.at(-1);
  if (row !== undefined && `${row} ${word}`.length <= most) rows[rows.length - 1] = `${row} ${word}`;
  else rows.push(word);
  return rows;
}, []);

/** A listener is plugged in before the run, and writes a sentence for whatever it hears. The sentences are the run's own. */
function listener(to: Group, run: Run) {
  const [wide, tall, rows, gap] = [12.4, 4.1, 6, 0.5];
  const x = 8.4;
  const board = put(to, new Group(), [x, 0, STATE_Z - 3.1]);
  board.rotation.x = FACING;
  const paint = matter('panel', { transparent: true });
  solid(board, slab(wide, tall, 0.24, { round: 0.3 }), paint);
  words(board, 'Listener', 0.34, [-wide / 2 + 0.45, tall / 2 - 0.5, 0.02], { role: 'dim', weight: 700 });
  words(board, 'narrative()', 0.3, [wide / 2 - 2.6, tall / 2 - 0.5, 0.02], { role: 'dim', mono: true, weight: 500 });
  const [leaves, left] = [AT.listen + 0.2, AT.listen + 0.4];
  const sentences = run.steps.filter(({ stage }) => TIMES[stage]!.keeps < left).flatMap((step) => step.says.flatMap((text, i) => wrap(text.trim(), 58).map((row, r) => ({
    when: TIMES[step.stage]!.keeps + i * 0.015 + r * 0.006,
    print: words(board, r ? `   ${row}` : row, 0.31, [-wide / 2 + 0.45, 0, 0.02], { role: i ? 'dim' : 'words', weight: i ? 500 : 650 }),
  }))));
  const cable = matter('line');
  const wire = solid(to, tube([[6.3, 0.35, STATE_Z - 2.7], [6.3, 0.14, STATE_Z - 1.1], [6.3, 0.2, STATE_Z + 1], [6.3, 0.14, -1.4]], 0.045, 40), cable, [0, 0, 0], false) as Mesh<TubeGeometry>;
  const pulse = solid(to, tube([[0, 0, -0.18], [0, 0, 0.18]], 0.19, 4), glow('gold', 0.9), [0, 0, 0], false);
  const hears = Object.values(TIMES).map(({ keeps }) => keeps);
  return (at: number) => {
    const here = win(AT.run - 0.8, AT.run - 0.55, at);
    const away = win(leaves, left, at);
    board.visible = here > 0.01 && away < 0.99;
    board.position.y = lerp(-1, 1.75, ease.back(here)) - away * 3;
    board.scale.setScalar(Math.max(0.001, here * (1 - away)));
    wire.visible = board.visible && away < 0.2;
    wire.geometry.setDrawRange(0, Math.floor(40 * win(AT.run - 0.62, AT.run - 0.45, at)) * 48);
    const heard = sentences.reduce((sum, { when }) => sum + win(when, when + 0.012, at), 0);
    const top = Math.max(0, heard - rows);
    sentences.forEach(({ when, print }, i) => {
      const row = i - top;
      print.position.y = tall / 2 - 1.15 - row * gap;
      fade(print, win(when, when + 0.02, at) * win(-0.9, -0.1, row));
    });
    const keeps = hears.find((when) => at > when && at < when + 0.12);
    pulse.visible = keeps !== undefined && wire.visible;
    if (keeps !== undefined) pulse.position.set(6.3, 0.3, lerp(-1.4, STATE_Z - 2.7, win(keeps, keeps + 0.12, at)));
  };
}

/** The question at the fork, and its answer. */
function gate(to: Group, run: Run) {
  const [x, z] = PLACE.pick!;
  const plate = put(to, new Group(), [x, 2.9, z - 0.9]);
  plate.rotation.x = FACING;
  const asks = words(plate, `${run.fork.key} is ${run.fork.value}?`, 0.38, [-1.75, 0.3, 0.02], { role: 'ink', weight: 700 });
  const yes = words(plate, `yes: ${run.fork.took}`, 0.38, [-1.75, -0.28, 0.02], { role: 'wrote', weight: 700 });
  const paper = matter('paper', { transparent: true, roughness: 0.75 });
  solid(plate, slab(4.1, 1.45, 0.14, { round: 0.2 }), paper);
  return (at: number) => {
    const here = ease.back(win(6.4, 6.52, at)) * (1 - win(7.3, 7.45, at));
    plate.visible = here > 0.01;
    plate.scale.setScalar(Math.max(0.001, here));
    fade(asks, 1);
    fade(yes, win(6.6, 6.68, at));
  };
}

/** What came out of the run, and later the question about it. */
function result(to: Group, run: Run) {
  const [key, value] = run.steps.at(-1)!.writes[0]!;
  const [x, z] = PLACE.day!;
  const make = (text: string, role: 'gold' | 'green') => {
    const flag = put(to, new Group(), [x, 2.7, z - 0.9]);
    flag.rotation.x = FACING;
    const print = words(flag, text, 0.44, [0, 0, 0.02], { role: 'onGold', weight: 750, from: 'middle' });
    solid(flag, slab(print.wide + 0.7, 0.95, 0.16, { round: 0.26 }), glow(role, 0.3));
    return flag;
  };
  const [says, why] = [make(`${key} ${value}`, 'gold'), make(`why ${value}?`, 'green')];
  return (at: number, clock: number) => {
    const asked = win(AT.why - 0.85, AT.why - 0.75, at);
    const gone = win(AT.back - 0.75, AT.back - 0.6, at);
    const come = ease.back(win(TIMES.day!.keeps + 0.05, TIMES.day!.keeps + 0.15, at));
    for (const [flag, much] of [[says, come * (1 - asked)], [why, ease.back(asked) * (1 - gone)]] as const) {
      flag.visible = much > 0.01;
      flag.scale.setScalar(Math.max(0.001, much));
      flag.position.y = 2.7 + Math.sin(clock * 1.8) * 0.06;
    }
  };
}

/** Other libraries take their light from the log. */
function built(to: Group) {
  const all = OTHERS.map(([name, what], i) => {
    const x = 1.2 + i * 6.2;
    const one = put(to, new Group(), [x, 0.75, LOG_Z + 5]);
    one.rotation.x = -Math.PI / 2 + 0.5;
    solid(one, slab(5.4, 2, 0.4, { round: 0.3 }), matter('tile'));
    solid(one, slab(5.56, 2.16, 0.12, { round: 0.36 }), glow('gold', 0.5), [0, 0, -0.3], false);
    words(one, name, 0.55, [0, 0.3, 0.02], { weight: 750, from: 'middle' });
    words(one, what, 0.42, [0, -0.45, 0.02], { role: 'dim', weight: 600, from: 'middle' });
    const line = solid(to, tube([[x, 0.2, LOG_Z + 1.5], [x, 0.16, LOG_Z + 2.4], [x, 0.2, LOG_Z + 3.7]], 0.1, 24), glow('gold', 0.6), [0, 0, 0], false) as Mesh<TubeGeometry>;
    return { one, line, from: AT.built - 0.62 + i * 0.09 };
  });
  return (at: number) => {
    for (const { one, line, from } of all) {
      const up = win(from + 0.05, from + 0.22, at);
      one.visible = up > 0.01;
      one.scale.setScalar(Math.max(0.001, ease.back(up)));
      const drawn = win(from, from + 0.12, at);
      line.visible = drawn > 0.01;
      line.geometry.setDrawRange(0, Math.floor(24 * drawn) * 48);
    }
  };
}
