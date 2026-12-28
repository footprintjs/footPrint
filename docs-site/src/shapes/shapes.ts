/** The kinds of flow, each with the moving picture of one recorded run. Their names and words are in ../kinds/kinds.ts. */
import { KINDS, type Kind, type KindId } from '../kinds/kinds.ts';
import type { Picture } from '../motion/iso.ts';
import { againPicture } from './again.ts';
import { asidePicture } from './aside.ts';
import { askPicture } from './ask.ts';
import { eachPicture } from './each.ts';
import { forkPicture } from './fork.ts';
import { insidePicture } from './inside.ts';
import { loopPicture } from './loop.ts';
import { severalPicture } from './several.ts';
import { stepsPicture } from './steps.ts';
import { streamPicture } from './stream.ts';
import { togetherPicture } from './together.ts';

/** The picture of a run, and what the record said while it ran. */
export interface Shown {
  readonly picture: Picture;
  /** The moment to show when nothing moves. */
  readonly still: number;
  readonly lines: readonly (readonly [at: number, text: string])[];
}
interface Drawn {
  /** What the picture shows, for readers who cannot see it. */
  readonly seen: string;
  readonly draw: () => Promise<Shown>;
}
export type Shape = Kind & Drawn;

const DRAWN: Readonly<Record<KindId, Drawn>> = {
  steps: { seen: 'A paper plane lands on three blocks in a row and leaves a footprint on each. Each block shows the value it wrote.', draw: stepsPicture },
  fork: { seen: 'Two orders come to the same fork. The first one matches the rule and goes to Express, the second one goes to Standard.', draw: forkPicture },
  several: { seen: 'A step asks three rules. Two match, and two planes arrive at their steps at the same time.', draw: severalPicture },
  together: { seen: 'Three checks start together and end one after the other. Then the order is confirmed.', draw: togetherPicture },
  each: { seen: 'One block becomes three, one for each item. They end in their own time, and three parcels stand in the order of the items.', draw: eachPicture },
  loop: { seen: 'A paper plane goes round between Draft and Check. The scores are 4, 7 and 9. After the 9 it leaves the loop.', draw: loopPicture },
  again: { seen: 'A step calls a bank. Two calls fail, the wait gets longer, and the third call is answered.', draw: againPicture },
  ask: { seen: 'The flow stops at a question. Its state goes to a database and night falls. A person says yes, and it carries on.', draw: askPicture },
  inside: { seen: 'A large block opens. Inside it are two more steps. The plane flies over them, and it closes again.', draw: insidePicture },
  aside: { seen: 'A second plane leaves the main way to send a mail. The first one flies on.', draw: asidePicture },
  stream: { seen: 'Words leave a step one by one and travel to a person.', draw: streamPicture },
};
/** All of them, in the order of the Features page. */
export const SHAPES: readonly Shape[] = KINDS.map((kind) => ({ ...kind, ...DRAWN[kind.id] }));

/** Those of the home page. The first and the last have the room of two. */
const FIRST: readonly KindId[] = ['fork', 'loop', 'together', 'each', 'again', 'ask', 'inside'];
export const HOME: readonly Shape[] = FIRST.map((one) => SHAPES.find(({ id }) => id === one)!);
