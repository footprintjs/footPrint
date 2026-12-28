/** The step reads the real number. On the chain, a black bar lies over it. */
import { call, chain, flown, hop, words, type Things } from '../../flight/hop.ts';
import { sure } from '../../kinds/tape.ts';
import { WORLDS } from '../../shapes/worlds.ts';
import { reads, story } from '../samples/keep-secrets-out-of-the-notes.ts';
import type { Seen } from '../pictures.ts';

export async function draw(things: Things): Promise<Seen> {
  const told = story.getEntries().flatMap(({ text }) => { const found = /(Write|Read) (\w+) = (.+)$/.exec(text.trim()); return found ? [{ about: `${found[1]} ${found[2]}`, value: found[3]!.replace(/^"(\[REDACTED\])"$/, '$1') }] : []; });
  sure('keep-secrets-out-of-the-notes', told.map(({ about, value }) => `${about} ${value}`).join() === 'Write card [REDACTED],Read card [REDACTED],Write paid "yes"');

  const one = hop([{ name: 'Take the card', stays: 0.9 }, { name: 'Charge it', stays: 2.3 }], { rests: 2.4 });
  const at = [one.comes[0]! + 0.3, one.comes[1]! + 0.6, one.comes[1]! + 1.7];
  const over = one.leaves[1]! + 0.2;
  return {
    picture: flown(WORLDS.each, over + 3.2, one, things, {
      sky: [call(one.x[1]!, reads, one.comes[1]! + 0.1, one.comes[1]! + 2.1, 'yes')],
      glass: [
        chain(told.map((slip, i) => ({ ...slip, x: one.x[i ? 1 : 0]!, at: at[i]!, ...(slip.value.startsWith('[') && { kind: 'hidden' as const }) }))),
        words(20, 226, 'the step', { from: one.comes[1]! + 0.3, kind: 'about' }), words(106, 226, 'reads the real number', { from: one.comes[1]! + 0.3 }),
        words(20, 250, 'the notes', { from: over, kind: 'about' }), words(106, 250, 'never had it', { from: over }),
      ],
    }),
    still: over + 0.9,
  };
}
