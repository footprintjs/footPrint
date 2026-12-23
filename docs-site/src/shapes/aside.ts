/** A second flow leaves on its own way. The first one does not wait for it. */
import { Scene, stay } from '../motion/iso.ts';
import { aside } from '../kinds/charts.ts';
import { order, sentence, sure, tape, wrote } from '../kinds/tape.ts';
import type { Shown } from './shapes.ts';
import { WORLDS } from './worlds.ts';

export async function asidePicture(): Promise<Shown> {
  const run = await tape(aside);
  // nobody on the main way hears the mail. That it is still being sent when the main way has ended is in checks/pages.test.mjs
  sure('aside', order(run, 'onStageStart').join() === 'take,mail,thanks');

  const s = new Scene(WORLDS.aside);
  s.way([[[-250, -30], [250, -30]]]);
  s.way([[[-20, -30], [-20, 92], [70, 92], [236, 92]]], 'dots');
  const take = s.block([-150, -30], 'Order', { w: 80 });
  const send = s.block([-20, -30], 'Mail', { w: 76 });
  const thanks = s.block([132, -30], 'Thanks', { w: 84 });
  const mail = s.block([84, 92], 'Send a mail', { w: 104 });
  const [, , there, said] = s.walk([[-250, -30], stay(take, 0.5), stay(send, 0.35), stay(thanks, 0.6), [246, -30]], 0.1);
  const [, , sent] = s.walk([[-20, -30], [-20, 92], stay(mail, 1.5), [226, 92]], there! + 0.35, { speed: 100, kind: 'foot pale' });
  mail.bar = [sent!, sent! + 1.5];
  s.sign(thanks, wrote(run, 'thanks', 'thanks')[0]!, said! + 0.15, said! + 1.7, 'yes');
  return {
    picture: s.done(),
    still: sent! + 0.7,
    lines: [[there! + 0.1, sentence(run, 'stage', 'mail')], [said! + 0.1, sentence(run, 'stage', 'thanks')]],
  };
}
