/** Three items make three branches. They end in their own time, and the results stand in the order of the items. */
import { Scene, stay, type At } from '../motion/iso.ts';
import { Track } from '../motion/track.ts';
import { each } from './charts.ts';
import { order, sentence, sure, tape, wrote } from './tape.ts';
import type { Shown } from './shapes.ts';
import { WORLDS } from './worlds.ts';

export async function eachPicture(): Promise<Shown> {
  const run = await tape(each);
  const items = JSON.parse(wrote(run, 'open', 'items')[0]!) as string[];
  const labels = items.map((_, i) => wrote(run, `pack~${i}/label`, 'label')[0]!);
  sure('each', items.length === 3 && labels.every(Boolean) && order(run, 'onSubflowExit').join() === 'pack~1,pack~2,pack~0');

  const s = new Scene(WORLDS.each);
  const rows = [-68, 0, 68];
  s.way([...rows.map((y): At[] => [[-88, 0], [-88, y], [130, y]]), [[-220, 0], [-88, 0]], [[130, 0], [226, 0]]]);
  const open = s.block([-150, 0], 'Basket', { w: 72 });
  const one = s.block([-6, 0], 'Pack each', { w: 88, d: 50 });
  const tray = s.block([134, 0], '', { w: 54, d: 196, h: 9 });
  const [, there, split] = s.walk([[-220, 0], stay(open, 0.5), [-88, 0]], 0.1, { fades: 1.4 });
  s.sign(open, `${items.length} items`, there! + 0.1, there! + 1.5);

  // one block becomes three, like cards in a hand
  const [apart, speed] = [split! + 0.05, 150];
  const starts = apart + (68 + 82) / speed;
  const back = starts + 40 * 0.042 + 2.1;
  one.moves = new Track().to(apart + 0.02, 0.12, { o: 0 }).to(back + 0.5, 0.12, { o: 1 });
  const ends = items.map((item, i) => {
    const y = rows[i]!;
    const [dx, dy] = [y * Math.sqrt(3) / 2, -y / 2]; // from its own place back to the middle one
    const block = s.block([-6, y], item, { w: 88, d: 50 });
    block.moves = new Track({ o: 0, x: dx, y: dy }).to(apart, 0.1, { o: 1 }).to(apart, 0.55, { x: 0, y: 0 }, 'back').to(back, 0.5, { x: dx, y: dy }).to(back + 0.5, 0.1, { o: 0 });
    const long = [40, 15, 25][i]! * 0.042; // the waits of the chart, slower
    block.bar = [starts, starts + long];
    const seen = s.walk([[-88, 0], ...(y ? [[-88, y] as At] : []), stay(block, long), stay([112, y], 0.1)], starts - (Math.abs(y) + 82) / speed, { speed, fades: 1.3 });
    const at = seen.at(-1)!;
    const parcel = s.block([134, y, 9], '', { w: 30, d: 30, h: 22, kind: 'parcel', over: 80 });
    parcel.moves = new Track({ o: 0, y: -26, s: 0.7 }).to(at, 0.35, { o: 1, y: 0, s: 1 }, 'back').to(back + 0.1, 0.3, { o: 0, y: -14 }, 'in');
    s.sign([134, y, 31], labels[i]!, at + 0.12, back);
    return { at, works: block.works };
  });
  const done = Math.max(...ends.map(({ at }) => at)) + 0.35;
  tray.works.push([done, done + 0.7]);
  return {
    picture: s.done(),
    still: done + 0.4,
    lines: [[apart + 0.1, sentence(run, 'fork')], [done, `${sentence(run, 'step', 'send', 1).replace(/^Step \d+: /, '')}`]],
    lit: [["'Open the basket'", open.works], ["'Pack each item'", [[apart - 0.1, apart + 0.7], [back - 0.1, back + 0.6]]], ["'Label it'", ends.flatMap(({ works }) => works)], ["'Hand over'", tray.works]],
  };
}
