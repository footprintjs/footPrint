/** One step holds a whole flow. It opens, the walk goes through it, and it closes again. */
import { Scene, stay } from '../motion/iso.ts';
import { Track } from '../motion/track.ts';
import { inside } from './charts.ts';
import { order, sentence, sure, tape, wrote } from './tape.ts';
import type { Shown } from './shapes.ts';
import { WORLDS } from './worlds.ts';

export async function insidePicture(): Promise<Shown> {
  const run = await tape(inside);
  const [total, card, paid, parcel] = [wrote(run, 'add', 'total')[0], wrote(run, 'pay/check', 'card')[0], wrote(run, 'pay/charge', 'paid')[0], wrote(run, 'send', 'parcel')[0]];
  sure('inside', Boolean(total && card && paid && parcel) && order(run, 'onStageStart').join() === 'add,pay/check,pay/charge,send');

  const s = new Scene(WORLDS.inside);
  s.way([[[-230, 0], [230, 0]]]);
  const add = s.block([-168, 0], 'Add up', { w: 72 });
  s.block([0, 0], '', { w: 176, d: 108, h: 6, kind: 'tray', over: -80 });
  const check = s.block([-42, 0, 6], 'Check', { w: 68, d: 52, h: 10 });
  const charge = s.block([42, 0, 6], 'Charge', { w: 68, d: 52, h: 10 });
  const send = s.block([168, 0], 'Send', { w: 72 });
  const lid = s.block([0, 0, 6], 'Pay', { w: 176, d: 108, h: 32, kind: 'lid', back: 0, over: 300 });
  const seen = s.walk([[-230, 0], stay(add, 0.4), stay([-104, 0], 0.5), stay(check, 0.6), stay(charge, 0.7), [104, 0], stay(send, 0.6), [226, 0]], 0.1);
  const [, first, door, one, two, out, last] = seen;
  lid.moves = new Track().to(door! - 0.1, 0.55, { o: 0, y: -46 }, 'out').to(out! + 0.1, 0.5, { o: 1, y: 0 }, 'soft');
  s.sign(add, total!, first! + 0.1, first! + 1.2);
  s.sign(check, card!, one! + 0.1, one! + 1.3);
  s.sign(charge, paid!, two! + 0.1, two! + 1.4, 'yes');
  s.sign(send, parcel!, last! + 0.1, last! + 1.5);
  return {
    picture: s.done(),
    still: two! + 0.7,
    lines: [[door!, sentence(run, 'subflow', 'pay')], [out!, sentence(run, 'subflow', 'pay', 1)]],
    lit: [["'Check the card'", check.works], ["'Charge it'", charge.works], ["'Add up'", add.works], ["'Pay'", [[door! - 0.1, out! + 0.2]]], ["'Send it'", send.works]],
  };
}
