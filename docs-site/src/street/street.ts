/**
 * The long picture at the top of the Features page: one order on its way through every kind of flow. The street turns
 * at each part, once to the lower right and once to the upper right, and a camera goes along with the walk.
 */
import { Block, Scene, seen, stay, type At, type Picture, type World } from '../motion/iso.ts';
import { CUSTOMER, OWNER, person } from '../motion/person.ts';
import { Track } from '../motion/track.ts';
import type { ShapeId } from '../shapes/shapes.ts';
import { order, sentence, sure, wrote, type Tape } from '../shapes/tape.ts';
import { WORLDS } from '../shapes/worlds.ts';
import { TAKES } from './order.ts';

const FLOOR: World = { ...WORLDS.ask, near: '#0b1436', far: '#050818' };
const [SPEED, STRIDE] = [300, 21];
/** Seconds of the picture for one ms of the run, for steps that run side by side. */
const SLOW = 0.07;

/** A place of one part of the street: how far `along` it, how far to the `side`, how high `up`. */
type Place = (along: number, side?: number, up?: number) => At;
type Points = Parameters<Scene['walk']>[0];

export interface Street {
  readonly picture: Picture;
  /** Moves the picture under the camera: for every window, and what a small one needs on top of that. */
  readonly camera: Track;
  readonly closer: Track;
  readonly still: number;
  /** When the walk is in each kind of flow. */
  readonly spans: readonly { readonly id: ShapeId; readonly from: number; readonly to: number }[];
  readonly lines: readonly (readonly [at: number, text: string])[];
}

export function street(run: Tape): Street {
  sure('street', order(run, 'onStageStart').join() === 'order,stock,card,address,extras,wrap,insure,each,each~0/pack,each~1/pack,each~2/pack,write,check,again,write,check,good,ask,ask,pay/charge,pay/charge,shipping,express,mail,thank');
  const s = new Scene(FLOOR, null);
  const spans: { id: ShapeId; from: number; to: number }[] = [];
  const lines: [number, string][] = [];
  /** Where the camera has to look: at which moment, and how far to the right. */
  const eyes: [number, number][] = [];
  let [corner, turn, t]: [At, number, number] = [[0, 0], 0, 0.6];

  const go = (points: Points, from: number, watched = true): number[] => {
    const at = s.walk(points, from, { speed: SPEED, stride: STRIDE, fades: 1.9 });
    if (watched) points.forEach((point, i) => {
      const { on, for: long } = 'on' in point ? point : { on: point, for: 0 };
      const [x] = seen(on instanceof Block ? on.at : on);
      eyes.push([at[i]!, x]);
      if (long) eyes.push([at[i]! + long, x]);
    });
    return at;
  };

  /**
   * Ways side by side: their steps are done in the picture in the same order as in the run. `done` is what the picture
   * shows, not what it was meant to show. The answer is when the last one is `out`.
   */
  const asInTheRun = (ways: readonly { readonly id: string; readonly done: number; readonly out: number }[]): number => {
    const drawn = [...ways].sort((a, b) => a.done - b.done).map(({ id }) => id);
    sure('street', drawn.join() === order(run, 'onWrite').filter((id) => drawn.includes(id)).join());
    return Math.max(...ways.map(({ out }) => out));
  };

  /** The next part of the street. `draw` gives back the moment at which the walk is at the end of it. */
  function part(id: ShapeId, long: number, draw: (p: Place, block: (at: At, name: string, more?: Parameters<Scene['block']>[2]) => Block) => number): void {
    const [x, y] = corner;
    const p: Place = turn % 2 ? (along, side = 0, up = 0) => [x + side, y - along, up] : (along, side = 0, up = 0) => [x + along, y + side, up];
    const world = WORLDS[id];
    const [mx, my] = seen(p(long / 2));
    s.add('ground', [0, 0], () => `<radialGradient id="glow-${id}"><stop offset="0" stop-color="${world.near}" stop-opacity=".95"/><stop offset=".5" stop-color="${world.near}" stop-opacity=".45"/><stop offset="1" stop-color="${world.near}" stop-opacity="0"/></radialGradient><ellipse cx="${mx.toFixed(0)}" cy="${my.toFixed(0)}" rx="250" ry="235" fill="url(#glow-${id})"/>`, -2000);
    const from = t;
    t = draw(p, (at, name, more) => s.block(at, name, { world, ...more }));
    spans.push({ id, from, to: t });
    corner = p(long);
    turn += 1;
  }

  part('steps', 190, (p, block) => {
    s.way([[p(-190), p(0)], [p(0), p(190)]]);
    const first = block(p(95), 'Order');
    const [, , there, end] = go([p(-60), p(0), stay(first, 0.5), p(190)], t);
    s.sign(first, `${wrote(run, 'order', 'total')[0]}`, there! + 0.1, there! + 1.6);
    lines.push([there!, sentence(run, 'stage', 'order')]);
    return end!;
  });

  part('together', 256, (p, block) => {
    const lanes = [['stock', 'Stock', -84], ['card', 'Card', 0], ['address', 'Address', 84]] as const;
    s.way([[p(0), p(42)], [p(206), p(256)], ...lanes.map(([, , side]) => [p(42), p(42, side), p(206, side), p(206)])]);
    const [, split] = go([p(0), p(42)], t);
    lines.push([split! - 0.1, sentence(run, 'fork')]);
    const begins = split! + (84 + 82) / SPEED;
    const ways = lanes.map(([id, name, side]) => {
      const one = block(p(124, side), name, { w: 74, d: 58 });
      const long = TAKES[id]! * SLOW;
      one.bar = [begins, begins + long];
      const at = go([p(42), ...(side ? [p(42, side)] : []), stay(one, long), p(206, side), ...(side ? [p(206)] : [])], begins - (Math.abs(side) + 82) / SPEED, !side);
      s.sign(one, wrote(run, id, id)[0]!, begins + long, begins + long + 1.5);
      return { id, done: one.bar[1], out: at.at(-1)! };
    });
    return go([p(206), p(256)], asInTheRun(ways))[1]!;
  });

  part('several', 336, (p, block) => {
    const lanes = [['wrap', 'Gift wrap', -76, 'paper'], ['insure', 'Insure', 0, 'cover'], ['guard', 'Guard', 76, 'cover']] as const;
    s.way([[p(0), p(160)], [p(320), p(336)], ...lanes.map(([, , side]) => [p(160), p(160, side), p(320, side), p(320)])]);
    const pick = block(p(88), 'Pick extras', { w: 100, d: 64, back: 17 });
    const [, there, split] = go([p(0), stay(pick, 0.9), p(160)], t);
    const said = sentence(run, 'selector');
    lines.push([there! + 0.2, said]);
    const ways = lanes.flatMap(([id, name, side, key], i) => {
      const one = block(p(240, side), name, { w: 92, d: 56 });
      const did = wrote(run, id, key)[0];
      sure('street', said.includes(`${id} "`) === Boolean(did));
      s.sign(p(68, -20, 13 + (2 - i) * 27), `${name.toLowerCase()} ${did ? '✓' : '✗'}`, there! + 0.12 + i * 0.2, there! + 1.7, did ? 'yes' : 'no');
      if (!did) return [];
      // they begin at the same moment, however long the way to them is
      const at = go([p(160), ...(side ? [p(160, side)] : []), stay(one, 0.4), p(320, side), ...(side ? [p(320)] : [])], split! + (76 - Math.abs(side)) / SPEED, !side);
      const done = at.at(side ? -3 : -2)! + 0.1;
      s.sign(one, did, done, done + 1.4);
      return [{ id, done, out: at.at(-1)! }];
    });
    return go([p(320), p(336)], asInTheRun(ways))[1]!;
  });

  part('each', 346, (p, block) => {
    const items = JSON.parse(wrote(run, 'order', 'items')[0]!) as string[];
    const sides = [-84, 0, 84];
    s.way([[p(0), p(108)], [p(288), p(346)], ...sides.map((side) => [p(108), p(108, side), p(288, side), p(288)])]);
    const one = block(p(196), 'Pack each', { w: 84, d: 58 });
    const [, split] = go([p(0), p(108)], t);
    lines.push([split! - 0.1, sentence(run, 'fork', undefined, 2)]);
    const begins = split! + (84 + 88) / SPEED;
    const back = begins + 3;
    one.moves = new Track().to(split!, 0.12, { o: 0 }).to(back + 0.5, 0.12, { o: 1 });
    const ways = items.map((item, i) => {
      const side = sides[i]!;
      const [[fx, fy], [mx, my]] = [seen(p(196, side)), seen(p(196))];
      const each = block(p(196, side), item, { w: 74, d: 58 });
      each.moves = new Track({ o: 0, x: mx - fx, y: my - fy }).to(split! - 0.05, 0.1, { o: 1 }).to(split! - 0.05, 0.5, { x: 0, y: 0 }, 'back').to(back, 0.5, { x: mx - fx, y: my - fy }).to(back + 0.5, 0.1, { o: 0 });
      const long = TAKES[item]! * SLOW;
      each.bar = [begins, begins + long];
      const at = go([p(108), ...(side ? [p(108, side)] : []), stay(each, long), p(288, side), ...(side ? [p(288)] : [])], begins - (Math.abs(side) + 88) / SPEED, !side);
      const parcel = s.block(p(196, side, 13), '', { w: 28, d: 28, h: 20, kind: 'parcel', over: 80 });
      parcel.moves = new Track({ o: 0, y: -26, s: 0.7 }).to(begins + long, 0.35, { o: 1, y: 0, s: 1 }, 'back').to(back - 0.3, 0.3, { o: 0, y: -14 }, 'in');
      s.sign(p(196, side, 33), wrote(run, `each~${i}/pack`, 'parcel')[0]!, begins + long + 0.1, back - 0.35);
      return { id: `each~${i}/pack`, done: each.bar[1], out: at.at(-1)! };
    });
    return go([p(288), p(346)], asInTheRun(ways))[1]!;
  });

  part('loop', 306, (p, block) => {
    s.way([[p(0), p(306)], [p(214), p(214, -94), p(84, -94), p(84)]]);
    const write = block(p(84), 'Write', { w: 82, d: 60 });
    const good = block(p(214), 'Good?', { w: 78, d: 60 });
    const pass = [stay(write, 0.4), stay(good, 0.5)];
    const at = go([p(0), ...pass, p(214, -94), p(84, -94), ...pass, p(306)], t);
    const scores = wrote(run, 'write', 'score');
    [1, 5].forEach((n, i) => {
      s.sign(write, `draft ${i + 1}`, at[n]! + 0.05, at[n]! + 1);
      s.sign(good, `${scores[i]} ${i ? '✓' : '✗'}`, at[n + 1]! + 0.1, at[n + 1]! + 1.2, i ? 'yes' : 'no');
    });
    lines.push([at[2]! + 0.4, sentence(run, 'loop', 'again')], [at[6]! + 0.1, sentence(run, 'condition', 'check', 1)]);
    return at.at(-1)!;
  });

  part('ask', 214, (p, block) => {
    s.way([[p(0), p(214)]]);
    const asks = block(p(100), 'Ask', { w: 84, d: 60 });
    const [, there, end] = go([p(0), stay(asks, 2.8), p(214)], t);
    const [dusk, dawn] = [there! + 0.5, there! + 2.4];
    const [x, y] = seen(p(100));
    s.thing([0, 0], `<radialGradient id="night"><stop offset="0" stop-color="#02040e" stop-opacity=".82"/><stop offset=".55" stop-color="#02040e" stop-opacity=".6"/><stop offset="1" stop-color="#02040e" stop-opacity="0"/></radialGradient><ellipse cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" rx="430" ry="330" fill="url(#night)"/>`, new Track({ o: 0 }).to(dusk, 0.6, { o: 1 }).to(dawn, 0.5, { o: 0 }), 'air', -9000);
    s.thing(p(100), [[-150, -84], [-96, -122], [-40, -96], [44, -128], [104, -104], [160, -132], [196, -70]].map(([sx, sy], i) => `<circle cx="${sx}" cy="${sy}" r="${i % 3 ? 1.2 : 1.8}" fill="#fff"/>`).join(''), new Track({ o: 0 }).to(dusk + 0.2, 0.5, { o: 1 }).to(dawn, 0.4, { o: 0 }), 'air', -8900);
    s.thing(p(100), '<g class="moon"><circle r="13"/><circle cx="5" cy="-4" r="10.5" class="bite"/></g>', new Track({ o: 0, x: -170, y: -60 }).to(dusk, 0.4, { o: 1 }).to(dusk + 0.4, 0.75, { x: -10, y: -124 }, 'even').to(dusk + 1.15, 0.75, { x: 150, y: -74 }, 'even').to(dawn - 0.05, 0.3, { o: 0 }), 'air', -8800);
    const arm = new Track().to(dawn - 0.4, 0.3, { r: -128 }, 'back').to(dawn + 1, 0.4, { r: 0 });
    s.thing(p(100, 74), (follow) => person({ ...OWNER, arm: follow(arm) }), undefined, 'air', -60);
    s.sign(p(100, 74, 40), (JSON.parse(run.kept!) as { pauseData: { question: string } }).pauseData.question, there! + 0.15, dawn - 0.5);
    s.sign(p(100, 74, 40), wrote(run, 'ask', 'answer')[0]!, dawn - 0.25, dawn + 1.2, 'yes');
    lines.push([there! + 0.2, sentence(run, 'pause')], [dawn, sentence(run, 'resume')]);
    return end!;
  });

  part('inside', 300, (p, block) => {
    s.way([[p(0), p(300)]]);
    const line = [[p(122), p(122, -152)]];
    s.way(line, 'cable');
    block(p(150), '', { w: 156, d: 108, h: 6, kind: 'tray', over: -80 });
    const charge = block(p(150, 0, 6), 'Charge', { w: 92, d: 62, h: 10, world: WORLDS.again });
    const lid = block(p(150, 0, 6), 'Pay', { w: 156, d: 108, h: 30, kind: 'lid', back: 0, over: 300 });
    block(p(122, -152), 'Bank', { w: 76, d: 62, h: 34, back: 0, world: WORLDS.again });
    const [, door, there, out, end] = go([p(0), stay(p(52), 0.35), stay(charge, 2.3), p(250), p(300)], t);
    lid.moves = new Track().to(door! - 0.05, 0.5, { o: 0, y: -46 }, 'out').to(out!, 0.45, { o: 1, y: 0 });
    const shake = new Track();
    [0, 1.3].forEach((after, i) => {
      const at = there! + 0.1 + after;
      const beam = new Track({ line: 0 }).to(at, 0.3, { line: 1 }, 'out').to(at + 0.4, 0.01, { line: 1 }).to(at + 0.41, 0.2, { o: 0 });
      s.way(line, i ? 'beam good' : 'beam bad', beam);
      s.sign(charge, `try ${i + 1} ${i ? '✓' : '✗'}`, at + 0.3, at + 1.2, i ? 'yes' : 'no');
      if (!i) for (let k = 0; k < 4; k += 1) shake.to(at + 0.3 + k * 0.06, 0.06, { x: k === 3 ? 0 : k % 2 ? -3 : 3 }, 'even');
      lines.push([at + 0.3, sentence(run, 'attempt', 'pay/charge', i).replace(/ in \d+ms(?= \(|\.)/, '')]);
    });
    charge.moves = shake;
    s.sign(p(250, 0, 0), wrote(run, 'pay/charge', 'paid')[0]!, out! - 0.05, out! + 1.4);
    spans.push({ id: 'again', from: there!, to: there! + 2.3 });
    return end!;
  });

  part('fork', 304, (p, block) => {
    s.way([[p(0), p(132), p(132, 66), p(266, 66), p(266), p(304)], [p(132), p(132, -66), p(266, -66), p(266)]]);
    const picks = block(p(72), 'Shipping', { w: 92, d: 62, back: 17 });
    const express = block(p(200, 66), 'Express', { w: 90, d: 56 });
    block(p(200, -66), 'Standard', { w: 90, d: 56 });
    const at = go([p(0), stay(picks, 0.7), p(132), p(132, 66), stay(express, 0.4), p(266, 66), p(266), p(304)], t);
    const [rule] = /"[^"]+"/.exec(sentence(run, 'condition', 'shipping'))!;
    s.sign(picks, `${rule.slice(1, -1).toLowerCase()} ✓`, at[1]! + 0.1, at[1]! + 1.3, 'yes');
    s.sign(express, wrote(run, 'express', 'ship')[0]!, at[4]! + 0.1, at[4]! + 1.5);
    lines.push([at[1]! + 0.15, sentence(run, 'condition', 'shipping')]);
    return at.at(-1)!;
  });

  part('aside', 280, (p, block) => {
    s.way([[p(0), p(280)]]);
    s.way([[p(124), p(124, 118), p(330, 118)]], 'dots');
    const mail = block(p(124), 'Mail', { w: 78, d: 58 });
    const sends = block(p(214, 118), 'Send a mail', { w: 104, d: 54 });
    const [, there, end] = go([p(0), stay(mail, 0.35), p(280)], t);
    const [, , sent] = s.walk([p(124), p(124, 118), stay(sends, 1.1), p(330, 118)], there! + 0.3, { speed: 150, kind: 'foot pale' });
    sends.bar = [sent!, sent! + 1.1];
    lines.push([there!, sentence(run, 'stage', 'mail')]);
    return end!;
  });

  part('stream', 300, (p, block) => {
    s.way([[p(0), p(92)]]);
    s.way([[p(92), p(262)]], 'belt');
    const thank = block(p(92), 'Thank', { w: 84, d: 62, back: 16 });
    const [, there] = go([p(0), stay(thank, 1.7)], t);
    const words = run.heard.filter(({ hook }) => hook === 'onToken').map(({ value }) => value!);
    const [[fx, fy], [tx, ty]] = [seen(p(118, 0, 6)), seen(p(244, 0, 6))];
    s.thing(p(284), person(CUSTOMER));
    words.forEach((word, i) => s.sign(p(118, 0, 6), word, there! + 0.3 + i * 0.6, there! + 1.75 + i * 0.6, 'paper', new Track().to(there! + 0.4 + i * 0.6, 1.3, { x: tx - fx, y: ty - fy }, 'even')));
    const whole = there! + 0.3 + words.length * 0.6 + 1.2;
    s.sign(p(284, 0, 42), words.join(' '), whole, whole + 2, 'yes');
    lines.push([there! + 0.3 + words.length * 0.6, sentence(run, 'emit')]);
    return whole + 2.2;
  });

  return film(s, { spans, lines, eyes, end: t });
}

/** Seconds of the way back to the start, when the run is over. */
const BACK = 1.7;

/** Puts the camera over the finished street. */
function film(s: Scene, { spans, lines, eyes, end }: { spans: Street['spans']; lines: Street['lines']; eyes: readonly [number, number][]; end: number }): Street {
  const picture = s.done(0, end + BACK);
  const [wide] = picture.size;
  const far = picture.place([0, 0])[0];
  const path = [...eyes].sort((a, b) => a[0] - b[0]);
  const on = (t: number) => {
    const n = path.findLastIndex(([at]) => at <= t);
    const [a, b] = [path[Math.max(0, n)]!, path[n + 1]];
    return b && b[0] > a[0] ? a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]) : a[1];
  };
  // a calm hand: where the walk is on average, a little before and a little after
  const calm = (t: number) => Array.from({ length: 21 }, (_, i) => on(t - 1 + i / 10)).reduce((sum, x) => sum + x, 0) / 21;
  const pan = (x: number) => ((far + x) / wide) * 100;
  const [first, last] = [calm(0) + 330, on(end) - 330];
  const near = (t: number) => pan(calm(t));
  const all = (t: number) => pan(Math.min(last, Math.max(first, calm(t))));
  const [camera, closer] = [new Track({ pan: all(0) }), new Track({ pan: near(0) - all(0) })];
  const BEAT = 0.4;
  for (let t = 0; t + BEAT < end - 0.1; t += BEAT) {
    camera.to(t, BEAT, { pan: all(t + BEAT) }, 'even');
    closer.to(t, BEAT, { pan: near(t + BEAT) - all(t + BEAT) }, 'even');
  }
  camera.to(end + 0.1, BACK - 0.2, { pan: all(0) });
  closer.to(end + 0.1, BACK - 0.2, { pan: near(0) - all(0) });
  const { from } = spans.find(({ id }) => id === 'loop')!;
  return { picture, camera, closer, still: from + 1.1, spans, lines: [...lines].sort((a, b) => a[0] - b[0]) };
}
