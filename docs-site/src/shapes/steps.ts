/** Three steps, one after the other. Each one leaves what it wrote. */
import { Scene, stay } from '../motion/iso.ts';
import { steps } from './charts.ts';
import { order, sentence, sure, tape, wrote } from './tape.ts';
import type { Shown } from './shapes.ts';
import { WORLDS } from './worlds.ts';

export async function stepsPicture(): Promise<Shown> {
  const run = await tape(steps, { input: { prices: [99, 50] } });
  const [total, tier, arrives] = [wrote(run, 'add', 'total')[0], wrote(run, 'tier', 'tier')[0], wrote(run, 'day', 'arrives')[0]];
  sure('steps', order(run, 'onStageEnd').join() === 'add,tier,day' && Boolean(total && tier && arrives));

  const s = new Scene(WORLDS.steps);
  s.way([[[-260, 0], [260, 0]]]);
  const blocks = [s.block([-132, 0], 'Add up'), s.block([0, 0], 'Set tier'), s.block([132, 0], 'Promise', { w: 92 })] as const;
  const seen = s.walk([[-240, 0], ...blocks.map((block) => stay(block, 0.7)), [250, 0]], 0.1);
  [total, tier, arrives].forEach((value, i) => s.sign(blocks[i]!, value!, seen[i + 1]! + 0.1, seen[3]! + 1.9));
  return {
    picture: s.done(),
    still: seen[3]! + 0.5,
    lines: [['add', 0], ['tier', 1], ['day', 1]].map(([step, nth], i): [number, string] => [seen[i + 1]! + 0.15, sentence(run, 'step', String(step), Number(nth)).replace(/^Step \d+: /, '')]),
    lit: ["'Add up'", "'Set tier'", "'Promise a day'"].map((text, i) => [text, blocks[i]!.works] as const),
  };
}
