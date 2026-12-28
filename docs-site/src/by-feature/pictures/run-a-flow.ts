/** An input goes on board, the plane flies over the steps, and at the end there is the state and the whole record. */
import { call, chain, flown, hop, words, type Things } from '../../flight/hop.ts';
import { sure } from '../../kinds/tape.ts';
import { WORLDS } from '../../shapes/worlds.ts';
import { asCode } from '../samples/as-code.ts';
import { commitLog, sharedState } from '../samples/run-a-flow.ts';
import type { Seen } from '../pictures.ts';

export async function draw(things: Things): Promise<Seen> {
  const wrote = commitLog.map(({ stage, overwrite }) => [stage, ...Object.entries(overwrite)[0]!] as const);
  sure('run-a-flow', wrote.map(([, key]) => key).join() === 'total,tier' && sharedState.total === 149);
  const one = hop([{ name: 'Add up', stays: 0.7 }, { name: 'Set tier', stays: 0.7 }], { from: 2, rests: 3.4 });
  const over = one.leaves[1]! + 1;
  return {
    picture: flown(WORLDS.together, over + 3.4, one, things, {
      sky: [call(62, 'input: [99, 50]', 0.7, 2.2), call(338, 'the end', over, over + 3.2, 'yes')],
      glass: [
        chain(wrote.map(([stage, key, value], i) => ({ about: String(stage), value: `${key}: ${asCode(value)}`, x: one.x[i]!, at: one.comes[i]! + 0.2 }))),
        words(20, 226, 'state', { from: over + 0.2, kind: 'about' }), words(82, 226, asCode(sharedState), { from: over + 0.2 }),
        words(20, 250, 'record', { from: over + 0.6, kind: 'about' }), words(82, 250, `${commitLog.length} steps, in their order`, { from: over + 0.6 }),
      ],
    }),
    still: over + 1.4,
  };
}
