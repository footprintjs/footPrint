/** The plane has landed. Somebody asks why, and walks back on foot over the steps that had a part in it. The mail stays as it is. */
import { sure } from '../../kinds/tape.ts';
import { Scene, stay, under } from '../../motion/iso.ts';
import { WORLDS } from '../../shapes/worlds.ts';
import { commitLog, steps, why } from '../samples/walk-back-from-any-value.ts';
import type { Seen } from '../pictures.ts';

export async function draw(): Promise<Seen> {
  sure('walk-back-from-any-value', commitLog.map(({ stageId }) => stageId).join() === 'add,mail,pick,air' && steps.map(({ stageId }) => stageId).join() === 'air,pick,add' && why.get('pick') === 'it picked the way' && why.get('add') === 'it wrote total');
  const { ship } = commitLog.at(-1)!.overwrite as { ship: string };

  const s = new Scene(WORLDS.again);
  const [add, mail, pick, air, road] = [under(-146, -72), under(-52, -18), under(46, 38), under(144, -18), under(-52, 94)];
  const start = under(-206, -106);
  s.way([[start, add, mail, pick, air], [pick, road]]);
  const [one, two, three, last] = [s.block(add, 'Add up', { w: 78 }), s.block(mail, 'Send a mail', { w: 86 }), s.block(pick, 'Pick shipping', { w: 100 }), s.block(air, 'By air', { w: 78 })];
  s.block(road, 'By road', { w: 78 });
  const flown = s.walk([start, stay(one!, 0.25), stay(two!, 0.25), stay(three!, 0.25), stay(last!, 0.5)], 0.1, { speed: 210, fades: 0.7, stands: 0.6 }).at(-1)!;
  s.sign(last!, `ship: '${ship}'`, flown + 0.2, flown + 1.6);
  const asks = flown + 1.85;
  s.sign(last!, 'Why?', asks, asks + 1);
  // it goes past the mail, because the mail had no part in it
  const beside = [[pick[0] - 62, pick[1] - 44], [add[0] + 52, add[1] - 44]] as const;
  const [, picked, , , summed] = s.back([last!, three!, ...beside, one!], asks + 0.4, { rests: 1.1 });
  s.sign(three!, why.get('pick')!, picked! + 0.1, picked! + 1.5, 'yes');
  s.sign(one!, why.get('add')!, summed! + 0.1, summed! + 2.4, 'yes');
  return { picture: s.done(1.2), still: summed! + 1.2 };
}
