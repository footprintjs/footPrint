/** The rules are asked one by one. Every way that matches is taken, at the same time. */
import { Scene, stay, type At } from '../motion/iso.ts';
import { several } from './charts.ts';
import { order, sentence, sure, tape, wrote } from './tape.ts';
import type { Shown } from './shapes.ts';
import { WORLDS } from './worlds.ts';

export async function severalPicture(): Promise<Shown> {
  const run = await tape(several);
  sure('several', order(run, 'onStageStart').join() === 'read,extras,wrap,insure');

  const s = new Scene(WORLDS.several);
  const lanes = [['wrap', 'Gift wrap', -74], ['insure', 'Insure', 0], ['cool', 'Cold box', 74]] as const;
  s.way([[[-230, 0], [46, 0]], ...lanes.map(([, , y]): At[] => [[46, 0], [46, y], [236, y]])]);
  const read = s.block([-150, 0], 'Read', { w: 72 });
  const pick = s.block([-30, 0], 'Pick', { w: 74, d: 74, back: 20 });
  const [, , there, split] = s.walk([[-230, 0], stay(read, 0.4), stay(pick, 1.5), [46, 0]], 0.1);
  const speed = 150;
  const ways = lanes.map(([id, name, y], i) => {
    const block = s.block([132, y], name);
    const [done] = wrote(run, id, 'done');
    s.sign([-48, -18, 13 + (2 - i) * 27], `${name.split(' ')[0]!.toLowerCase()} ${done ? '✓' : '✗'}`, there! + 0.15 + i * 0.3, there! + 1.9, done ? 'yes' : 'no');
    if (!done) return [`'${name}'`, []] as const;
    const from = split! + (74 - Math.abs(y)) / speed;
    const seen = s.walk([[46, 0], ...(y ? [[46, y] as At] : []), stay(block, 0.8), [232, y]], from, { speed });
    s.sign(block, done, seen.at(-2)! + 0.1, seen.at(-2)! + 1.6);
    return [`'${name}'`, block.works] as const;
  });
  return {
    picture: s.done(),
    still: there! + 1.2,
    lines: [[there! + 0.4, sentence(run, 'selector')]],
    lit: [["'Read the order'", read.works], ["'Pick extras'", pick.works], ...ways],
  };
}
