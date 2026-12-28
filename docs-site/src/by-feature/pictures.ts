/**
 * The moving picture of each feature. A kind of flow has its own in ../shapes/, and the others have theirs in `pictures/`. What is built is a small
 * paper world, and what happens while a flow runs is a short flight (../flight/hop.ts). All values come from a run.
 */
import type { Things } from '../flight/hop.ts';
import { SHAPES } from '../shapes/shapes.ts';
import type { Feature } from './list.ts';
import type { Picture } from '../motion/iso.ts';
import plane from '../real/pictures/plane.webp';
import recorder from '../real/pictures/recorder.webp';
import storm from '../real/pictures/storm.webp';

/** The picture of a run, and the moment to show when nothing moves. */
export interface Seen { readonly picture: Picture; readonly still: number }

/** What each one shows, for readers who cannot see it. Its drawing is in `pictures/<slug>.ts`. */
const TELLS: Readonly<Record<string, string>> = {
  'inside-a-step': 'A paper plane lands on two steps. A sheet shows the state: the first step writes two values. The second one adds to the first value, deletes the other, and reads.',
  'run-a-flow': 'An input goes on board of a paper plane. It flies over two steps in the sky, and each one adds a slip to a chain. At the end the state and the record are there.',
  recorders: 'A paper plane flies over two steps. Three recorders hear each event in the same moment: one tells the story, one counts, and one writes down the names.',
  'when-something-fails': 'A paper plane flies over three steps. The mail fails, the failure is kept, and the plane goes on. At the third step the bank says no and the plane falls. The chain of what happened is still there.',
  'keep-secrets-out-of-the-notes': 'A paper plane flies over two steps. The step reads the real number of the card. On the chain, a black bar lies over it.',
  'know-how-long-it-may-take': 'A paper plane waits on its pad while the time limits of three steps are added up on a bar. They fit into the time it has, and it flies.',
  'hand-it-to-an-ai-as-a-tool': 'A small robot reads what the chart says about itself, sends a paper plane with a question, and gets one back with the price.',
  'get-the-drawing-for-free': 'A chart of four steps draws itself on a sheet, box by box. Then a paper plane flies one of its ways, and the drawing shows the same way.',
  'the-record-outlives-the-program': 'A paper plane flies over steps, and each one goes into a file. Then the program is killed: the plane is gone and the sky is dark. The lines are still in the file.',
  'walk-back-from-any-value': 'A paper plane lands at the last step. Then green footprints walk back over the two steps that had a part in the value. The mail had none.',
};
const DRAWN = import.meta.glob<{ draw: (things: Things) => Promise<Seen> }>('./pictures/*.ts');

export async function pictureOf({ slug, kind }: Pick<Feature, 'slug' | 'kind'>): Promise<Seen & { readonly seen: string }> {
  const shape = SHAPES.find(({ id }) => id === kind);
  if (shape) return { ...(await shape.draw()), seen: shape.seen };
  const [seen, load] = [TELLS[slug], DRAWN[`./pictures/${slug}.ts`]];
  if (!seen || !load) throw new Error(`“${slug}” has no picture. Write ./pictures/${slug}.ts, and tell in pictures.ts what it shows.`);
  return { ...(await (await load()).draw({ plane, recorder, storm })), seen };
}
