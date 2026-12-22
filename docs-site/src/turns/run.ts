/**
 * One program with one thread: a flow with a slow recorder in the queue, another request, and a timer that has been
 * ready since the start. Who gets a turn when is decided by the library and by JavaScript. Only the length of each
 * piece of work is ours.
 */
import { flowChart, FlowChartExecutor } from 'footprintjs';
import { clock } from '../shapes/clock.ts';
import { sure } from '../shapes/tape.ts';

/** How long each piece of work takes, in ms. The page says so. */
export const COST = { step: 2, note: 1, other: 1, timer: 1 } as const;
/** How often the other request needs a turn. */
const OTHERS = 6;

export type Who = 'flow' | 'other' | 'notes' | 'timer';
export interface Turn {
  readonly who: Who;
  /** The step that runs, for a turn of the flow. */
  readonly step?: string;
  readonly from: number;
  readonly to: number;
  /** How many events the step made, or how many the recorder wrote down. */
  readonly events: number;
  /** How many events are in the queue after it. */
  readonly left: number;
}

export async function takeTurns() {
  const time = clock();
  const turns: Turn[] = [];
  let [made, noted] = [0, 0];
  const turn = (who: Who, ms: number, events = 0, step?: string) => {
    const last = turns.at(-1);
    // notes that follow each other without a pause are one turn
    const goesOn = who === 'notes' && last?.who === who && last.to === time.now;
    const from = goesOn ? last.from : time.now;
    if (goesOn) turns.pop();
    turns.push({ who, from, to: time.now + ms, events: events + (goesOn ? last.events : 0), left: made - noted, ...(step && { step }) });
    time.work(ms);
  };

  const chart = flowChart<{ packed: number; label: string; sent: boolean }>('Pack', (scope) => {
    for (let thing = 1; thing <= 10; thing += 1) scope.packed = thing;
    turn('flow', COST.step, 10, 'Pack');
  }, 'pack')
    .addFunction('Send', (scope) => {
      scope.label = 'A 14';
      scope.sent = true;
      turn('flow', COST.step, 2, 'Send');
    }, 'send')
    .build();
  const executor = new FlowChartExecutor(chart);
  // told at once, only to know how long the queue is
  executor.attachScopeRecorder({ id: 'count', onWrite: () => { made += 1; } });
  executor.attachScopeRecorder({ id: 'slow', onWrite: () => { noted += 1; turn('notes', COST.note, 1); } }, { delivery: 'deferred' });

  // the queue looks at the clock of the computer to know when its 2 ms are over, so for this run it gets ours
  const { now } = performance;
  performance.now = () => time.now;
  try {
    const timer = new Promise<void>((done) => setTimeout(() => { turn('timer', COST.timer); done(); }, 0));
    const other = (async () => {
      for (let i = 0; i < OTHERS; i += 1) {
        await null;
        turn('other', COST.other);
      }
    })();
    await executor.run();
    const result = time.now;
    await Promise.all([other, timer]);
    const { flushes, budgetExhausted, drops } = executor.getSnapshot().observerStats!;
    sure('turns', noted === 12 && drops === 0);
    return { turns, result, stats: { flushes, budgetExhausted, drops } };
  } finally {
    performance.now = now;
  }
}
