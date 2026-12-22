/** Three checks start together. The next step waits for the last of them. */
import { Scene, stay, type At } from '../motion/iso.ts';
import { together } from './charts.ts';
import { order, sentence, sure, tape, wrote } from './tape.ts';
import type { Shown } from './shapes.ts';
import { WORLDS } from './worlds.ts';

export async function togetherPicture(): Promise<Shown> {
  const run = await tape(together);
  const ends = order(run, 'onStageEnd');
  sure('together', ends.join() === 'order,stock,address,card,confirm');

  const s = new Scene(WORLDS.together);
  const lanes = [['stock', 'Stock', -72, 20], ['card', 'Card', 0, 60], ['address', 'Address', 72, 40]] as const;
  s.way(lanes.map(([, , y]): At[] => [[-104, 0], [-104, y], [82, y], [82, 0]]).concat([[[-214, 0], [-104, 0]], [[82, 0], [222, 0]]]));
  const first = s.block([-158, 0], 'Order', { w: 68, d: 50 });
  const last = s.block([150, 0], 'Confirm', { w: 84, d: 50 });
  const [, , split] = s.walk([[-216, 0], stay(first, 0.35), [-104, 0]], 0.1, { fades: 2.4 });
  const speed = 150;
  const begins = split! + (72 + 94) / speed;
  // the three waits of the chart, 30 times slower
  const arrive = lanes.map(([id, name, y, ms]) => {
    const block = s.block([-10, y], name, { w: 88, d: 50 });
    const long = ms * 0.032;
    block.bar = [begins, begins + long];
    const from = begins - (Math.abs(y) + 94) / speed;
    const seen = s.walk([[-104, 0], ...(y ? [[-104, y] as At] : []), stay(block, long), [82, y], ...(y ? [[82, 0] as At] : [])], from, { fades: 2.4 });
    s.sign(block, wrote(run, id, id)[0]!, begins + long, begins + long + 1.3);
    return { text: `'${name}'`, works: block.works, at: seen.at(-1)! };
  });
  const all = Math.max(...arrive.map(({ at }) => at));
  const [, done] = s.walk([[82, 0], stay(last, 0.7), [220, 0]], all, { fades: 1.2 });
  s.sign(last, 'confirmed', done! + 0.1, done! + 1.5, 'yes');
  return {
    picture: s.done(),
    still: begins + 60 * 0.032 + 0.1,
    lines: [[split! - 0.2, sentence(run, 'fork')], [done! + 0.1, sentence(run, 'stage', 'confirm')]],
    lit: [["'Order comes in'", first.works], ...arrive.map(({ text, works }) => [text, works] as const), ["'Confirm'", last.works]],
  };
}
