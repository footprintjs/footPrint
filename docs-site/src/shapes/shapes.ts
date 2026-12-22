/** The kinds of flow the site shows, in the order of the street: their words, and the picture of one recorded run each. */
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
  /** When which part of the chart's code is at work: a text in that part, and from when to when. */
  readonly lit: readonly (readonly [text: string, spans: readonly (readonly [from: number, to: number])[]])[];
}
export type ShapeId = 'steps' | 'together' | 'several' | 'each' | 'loop' | 'ask' | 'inside' | 'again' | 'fork' | 'aside' | 'stream';
export interface Shape {
  readonly id: ShapeId;
  readonly name: string;
  readonly what: string;
  /** What to call for it. */
  readonly call: string;
  /** What the picture shows, for readers who cannot see it. */
  readonly seen: string;
  readonly draw: () => Promise<Shown>;
}

export const SHAPES: readonly Shape[] = [
  { id: 'steps', name: 'Step by step', what: 'One step hands over to the next. Each one leaves what it wrote.', call: 'addFunction()', seen: 'Footprints walk over three blocks in a row. Each block shows the value it wrote.', draw: stepsPicture },
  { id: 'together', name: 'Many at once', what: 'Steps that do not need each other start together. The next one waits for the last of them.', call: 'addListOfFunction()', seen: 'Three checks start together and end one after the other. Then the order is confirmed.', draw: togetherPicture },
  { id: 'several', name: 'Pick several', what: 'Every rule that matches gets its way, and all of them run at the same time.', call: 'addSelectorFunction()', seen: 'A step asks three rules. Two match, and two walks leave at the same time.', draw: severalPicture },
  { id: 'each', name: 'One for each', what: 'Every item gets its own branch, up to the limit you set. The results come back in order.', call: 'addParallelForEach()', seen: 'One block becomes three, one for each item. They end in their own time, and three parcels stand in the order of the items.', draw: eachPicture },
  { id: 'loop', name: 'Loop', what: 'Go round until it is good enough. Every pass has its own place in the record.', call: 'loopTo()', seen: 'Footprints go round between Draft and Check. The scores are 4, 7 and 9. After the 9 they leave the loop.', draw: loopPicture },
  { id: 'ask', name: 'Ask a person', what: 'The flow stops, and all it knows becomes a small piece of JSON. Keep it for a minute or a month.', call: 'addPausableFunction()', seen: 'The flow stops at a question. Its state goes to a database and night falls. A person says yes, and it carries on.', draw: askPicture },
  { id: 'inside', name: 'A flow in a flow', what: 'Put a whole flow into one step of another one. It keeps a record of its own.', call: 'addSubFlowChartNext()', seen: 'A large block opens. Inside it are two more steps. The footprints go through them, and it closes again.', draw: insidePicture },
  { id: 'again', name: 'Try again', what: 'Say how often, and how long to wait. The failed tries are in the record too.', call: 'retry()', seen: 'A step calls a bank. Two calls fail, the wait gets longer, and the third call is answered.', draw: againPicture },
  { id: 'fork', name: 'Fork', what: 'The first rule that matches picks the way. The record keeps the rule, and what it saw.', call: 'addDeciderFunction()', seen: 'Two orders come to the same fork. The first one matches the rule and goes to Express, the second one goes to Standard.', draw: forkPicture },
  { id: 'aside', name: 'On the side', what: 'Start another flow and do not wait for it.', call: 'addDetachAndForget()', seen: 'A second pair of footprints leaves the main way to send a mail. The main walk goes on.', draw: asidePicture },
  { id: 'stream', name: 'Stream', what: 'Hand over words while the step is still at work, as a chat does.', call: 'addStreamingFunction()', seen: 'Words leave a step one by one and travel to a person.', draw: streamPicture },
];
