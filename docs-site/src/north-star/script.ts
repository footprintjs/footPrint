/** The film of the home page: its clock in seconds and its words. The values come from a recorded run. */
import type { Run } from '../order/record.ts';

export const T = {
  read: 6.6, forget: 13.3, run: 16.6, ask: 18.4, guess: 19, snap: 23, wind: 24, flow: 25.2, drop: 28.4, built: 33.6, walk: 35, stood: 41.6, back: 43, found: 48.4, rise: 50.4, stars: 54, end: 60.4,
} as const;

export interface Beat { readonly id: string; readonly name: string; readonly from: number; readonly to: number; readonly h: string; readonly s: string; /** The moment to show when less motion is asked for. */ readonly still?: number }

export function beats(run: Run): readonly Beat[] {
  const wrote = (stage: string) => run.steps.find((step) => step.stage === stage)!.writes[0]![1];
  const [arrives, total, tier] = [wrote('day'), wrote('add'), wrote('tier')];
  return [
    { id: 'start', name: 'Start', from: 0, to: 6.2, h: 'Code that AI can follow.', s: 'With footprintjs, the flow of your business logic comes first. AI fills in the steps, and every run leaves a trail that people and AI can walk back.' },
    { id: 'read', name: 'In chunks', from: T.read, to: 16.1, h: 'Today, AI reads code in chunks.', s: 'It has to rebuild the flow in its head, piece by piece. The next session starts over.', still: T.forget - 0.3 },
    { id: 'guess', name: 'The dots', from: T.run, to: 24.4, h: 'Then the code runs, and AI joins the dots.', s: 'A log line here, a value there. These lines do not say how they belong together.' },
    { id: 'flow', name: 'Flow first', from: T.flow - 0.4, to: 34.2, h: 'What if the flow came first?', s: 'The business logic is a flowchart, and the flowchart is real code. AI fills in one small step at a time.' },
    { id: 'walk', name: 'Footprints', from: T.walk - 0.4, to: 42.4, h: 'And each step left a footprint?', s: 'What it read and what it wrote stay behind. Each fork says which rule it followed.' },
    { id: 'back', name: 'Walk back', from: T.back - 0.2, to: 49.8, h: 'Then AI just walks back.', s: `It reads the steps on the way and skips the rest. It arrives ${arrives} because it went ${wrote('standard')}, because no rule matched a ${tier} tier, because the total was ${total}.` },
    { id: 'star', name: 'North Star', from: T.rise + 0.4, to: 57, h: 'That is our North Star.', s: 'Every result walked back to its cause, and an honest word where the trail ends.' },
    { id: 'rest', name: 'Begin', from: 57.4, to: Infinity, h: 'Start with the flow.', s: '' },
  ];
}

/** The film tells of an order that no rule matched. If the run says otherwise, the build stops. */
export function agrees(run: Run): Run {
  const path = run.why.map(({ from, to }) => `${from}<${to}`).join();
  if (run.fork.matched || path !== 'day#5<standard#4,standard#4<pick#3,pick#3<tier#1,tier#1<add#0' || run.gaps.length !== 1)
    throw new Error('The home page film no longer agrees with its recorded run.');
  return run;
}
