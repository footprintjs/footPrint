/** The kinds of flow on the home page, each with the picture of one recorded run. Their names and words are those of the Features page (../kinds/kinds.ts). */
import { KINDS, type Kind, type KindId } from '../kinds/kinds.ts';
import type { Picture } from '../motion/iso.ts';
import { againPicture } from './again.ts';
import { askPicture } from './ask.ts';
import { eachPicture } from './each.ts';
import { forkPicture } from './fork.ts';
import { insidePicture } from './inside.ts';
import { loopPicture } from './loop.ts';
import { togetherPicture } from './together.ts';

/** The picture of a run, and what the record said while it ran. */
export interface Shown {
  readonly picture: Picture;
  /** The moment to show when nothing moves. */
  readonly still: number;
  readonly lines: readonly (readonly [at: number, text: string])[];
}
interface Drawn {
  readonly id: KindId;
  /** What the picture shows, for readers who cannot see it. */
  readonly seen: string;
  readonly draw: () => Promise<Shown>;
  /** It has the room of two. */
  readonly wide?: true;
}
export type Shape = Kind & Drawn;

const DRAWN: readonly Drawn[] = [
  { id: 'fork', wide: true, seen: 'Two orders come to the same fork. The first one matches the rule and goes to Express, the second one goes to Standard.', draw: forkPicture },
  { id: 'loop', seen: 'Footprints go round between Draft and Check. The scores are 4, 7 and 9. After the 9 they leave the loop.', draw: loopPicture },
  { id: 'together', seen: 'Three checks start together and end one after the other. Then the order is confirmed.', draw: togetherPicture },
  { id: 'each', seen: 'One block becomes three, one for each item. They end in their own time, and three parcels stand in the order of the items.', draw: eachPicture },
  { id: 'again', seen: 'A step calls a bank. Two calls fail, the wait gets longer, and the third call is answered.', draw: againPicture },
  { id: 'ask', seen: 'The flow stops at a question. Its state goes to a database and night falls. A person says yes, and it carries on.', draw: askPicture },
  { id: 'inside', wide: true, seen: 'A large block opens. Inside it are two more steps. The footprints go through them, and it closes again.', draw: insidePicture },
];
export const SHAPES: readonly Shape[] = DRAWN.map((drawn) => ({ ...KINDS.find(({ id }) => id === drawn.id)!, ...drawn }));
