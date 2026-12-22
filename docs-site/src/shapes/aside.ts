/** A second flow leaves on its own way. The first one does not wait for it. */
import { Scene, stay } from '../motion/iso.ts';
import { aside } from './charts.ts';
import { order, sentence, sure, tape } from './tape.ts';
import type { Shown } from './shapes.ts';
import { WORLDS } from './worlds.ts';

export async function asidePicture(): Promise<Shown> {
  const run = await tape(aside);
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
  s.sign(thanks, 'done', said! + 0.15, said! + 1.7, 'yes');
  s.sign(mail, 'sent', sent! + 1.5, sent! + 2.9);
  return {
    picture: s.done(),
    still: sent! + 0.7,
    lines: [[there! + 0.1, sentence(run, 'stage', 'mail')], [said! + 0.1, sentence(run, 'stage', 'thanks')]],
    lit: [["'Send a mail'", mail.works], ["'Take the order'", take.works], ['.addDetachAndForget(', send.works], ["'Say thanks'", thanks.works]],
  };
}
