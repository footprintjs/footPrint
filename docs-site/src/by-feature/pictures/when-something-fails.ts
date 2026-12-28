/** One failure is kept, and the plane goes on. The next one ends the flight. The chain is still there, and it says where. */
import { call, chain, flown, hop, words, type Things } from '../../flight/hop.ts';
import { sure } from '../../kinds/tape.ts';
import type { Moves } from '../../motion/iso.ts';
import { Track } from '../../motion/track.ts';
import { WORLDS } from '../../shapes/worlds.ts';
import { asCode } from '../samples/as-code.ts';
import { failure, sharedState, thrown } from '../samples/when-something-fails.ts';
import type { Seen } from '../pictures.ts';

export async function draw(things: Things): Promise<Seen> {
  const { amount, mail } = sharedState as { amount: number; mail: { message: string } };
  const { message } = thrown as Error;
  sure('when-something-fails', amount === 149 && mail.message === 'no such address' && message === 'the bank said no' && failure?.stage?.runtimeStageId === 'charge#2');

  const one = hop([{ name: 'Add up', stays: 0.6 }, { name: 'Send a mail', stays: 0.9, ends: 'kept' }, { name: 'Charge', stays: 0.6, ends: 'fatal' }], { end: 'falls' });
  const [first, second, third] = one.comes.map((at) => at + 0.15);
  const over = one.leaves[2]! + 1.2;
  const weather = new Track({ o: 0, x: 40 }).to(third! - 0.9, 0.7, { o: 1, x: 0 }, 'out').to(over + 1.6, 0.6, { o: 0 });
  const cloud = (follow: Moves) => `<g transform="translate(${one.x[2]! + 8} 30)"><image href="${things.storm.src}" x="-62" y="-31" width="124" height="62" ${follow(weather)}/></g>`;
  return {
    picture: flown(WORLDS.again, over + 3.4, one, things, {
      sky: [cloud, call(one.x[1]!, 'kept: it goes on', second! + 0.3, one.leaves[1]! + 0.5, 'yes')],
      glass: [
        chain([
          { about: 'Add up', value: `amount: ${amount}`, x: one.x[0]!, at: first! },
          { about: 'Send a mail', value: mail.message, x: one.x[1]!, at: second!, kind: 'kept' },
          { about: 'Charge the card', value: message, x: one.x[2]!, at: third!, kind: 'fatal' },
        ]),
        words(20, 226, 'you get', { from: over, kind: 'about' }), words(98, 226, String(thrown), { from: over, kind: 'fatal' }),
        words(20, 250, 'still here', { from: over + 0.5, kind: 'about' }), words(98, 250, `${asCode({ amount })}, and the mail`, { from: over + 0.5 }),
      ],
    }),
    still: over + 1.2,
  };
}
