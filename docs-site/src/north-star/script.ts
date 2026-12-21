/** The film of the home page: its clock in seconds, its words, and where things stand. The values come from a recorded run. */
import type { Run } from '../order/record.ts';

export const T = {
  ask: 1.4, scatter: 5, guess: 10.4, snap: 14.6, wind: 15.6, walk: 16.8, stood: 24, back: 25.6, found: 31, rise: 33, stars: 36.6, end: 43,
} as const;

export interface Beat { readonly id: string; readonly name: string; readonly from: number; readonly to: number; readonly h: string; readonly s: string }

export function beats(run: Run): readonly Beat[] {
  const wrote = (stage: string) => run.steps.find((step) => step.stage === stage)!.writes[0]![1];
  const [arrives, total, tier] = [wrote('day'), wrote('add'), wrote('tier')];
  return [
    { id: 'start', name: 'The question', from: 0, to: 4.7, h: 'Software that can explain itself.', s: 'footprintjs records how a result came to be, while it happens. So a person or an AI agent can ask why, and get the answer from the record.' },
    { id: 'pieces', name: 'Pieces', from: T.scatter, to: 10.1, h: 'Today the answer is in pieces.', s: 'A bit in the code, a bit in the logs, a bit in the state.' },
    { id: 'guess', name: 'Guessing', from: T.guess, to: 15.4, h: 'So everyone guesses.', s: 'The pieces do not say how they belong together. People guess, and so do agents.' },
    { id: 'walk', name: 'Footprints', from: T.walk - 0.6, to: 25.1, h: 'What if every step left a footprint?', s: 'You write the work as a flowchart. Each step leaves what it read and what it wrote, and each fork says which rule it followed.' },
    { id: 'back', name: 'Walk back', from: T.back - 0.2, to: 32.4, h: 'Then you just walk back.', s: `It arrives ${arrives} because it went ${wrote('standard')}. It went ${wrote('standard')} because no rule matched a ${tier} tier. And the tier came from the total: ${total}.` },
    { id: 'star', name: 'North Star', from: T.rise + 0.4, to: 39.6, h: 'That is our North Star.', s: 'Every result walked back to its cause, and an honest word where the trail ends.' },
    { id: 'rest', name: 'Begin', from: 40, to: Infinity, h: 'Ask your software why.', s: '' },
  ];
}

/** The film tells of an order that no rule matched. If the run says otherwise, the build stops. */
export function agrees(run: Run): Run {
  const path = run.why.map(({ from, to }) => `${from}<${to}`).join();
  if (run.fork.matched || path !== 'day#5<standard#4,standard#4<pick#3,pick#3<tier#1,tier#1<add#0' || run.gaps.length !== 1)
    throw new Error('The home page film no longer agrees with its recorded run.');
  return run;
}

/** The boxes stand in one row, in the order the run walked them. */
export const GAP = 4.2;
export const boxAt = (i: number) => i * GAP;

/** Bits of code, logs and state, as they lie about. They are examples, not a record. */
export const SCRAPS: readonly (readonly [text: string, kind: 'code' | 'log' | 'state'])[] = [
  ['if (total > 100)', 'code'], ['INFO  order saved', 'log'], ['tier: "standard"', 'state'], ['POST /orders  201', 'log'], ['total: 62', 'state'], ['return ship', 'code'], ['WARN  slow reply', 'log'], ['ship: "standard"', 'state'],
  ['getTier(order)', 'code'], ['INFO  user 5127', 'log'], ['days = 5', 'code'], ['cart: [50, 12]', 'state'], ['DEBUG  cache hit', 'log'], ['rules.find(…)', 'code'], ['INFO  mail sent', 'log'], ['note: "Thank you!"', 'state'], ['GET /stock  200', 'log'], ['switch (tier)', 'code'],
];
