/** The same flow with the same slow recorder, attached in three ways. What it gives back is who was busy when. */
import { flowChart, FlowChartExecutor } from 'footprintjs';
import { listenForRecorderEvents, workerRecorder, type RecorderWorkerPort } from 'footprintjs/worker-recorders';
import { clock } from '../kinds/clock.ts';
import { written } from '../kinds/tape.ts';

/** How long each piece takes, in ms. The page says so beside the picture. */
export const COST = { note: 4, bank: 10 } as const;

export interface Span {
  /** Whose hands: the one thread every program has, or the second one of a worker. */
  readonly hands: 1 | 2;
  readonly what: 'step' | 'wait' | 'note';
  readonly from: number;
  readonly to: number;
  /** The step, or the number of the event that is written down. */
  readonly of: string;
}
export type Way = 'inline' | 'deferred' | 'worker';
export interface Race {
  readonly way: Way;
  readonly spans: readonly Span[];
  /** When each event happened, in which step, and what was written. */
  readonly events: readonly { readonly at: number; readonly step: string; readonly what: string }[];
  /** When the app has its result, and when the last note is written. */
  readonly done: number;
  readonly noted: number;
}

/** Two ends that are joined, as a worker and its owner are. */
function ports(): readonly [RecorderWorkerPort, RecorderWorkerPort] {
  const ends = [new Map<string, Set<(value: unknown) => void>>(), new Map<string, Set<(value: unknown) => void>>()] as const;
  const end = (mine: number): RecorderWorkerPort => ({
    postMessage: (message) => queueMicrotask(() => ends[1 - mine]!.get('message')?.forEach((hear) => hear(structuredClone(message)))),
    on: (event, hear) => ends[mine]!.set(event, (ends[mine]!.get(event) ?? new Set()).add(hear)),
    removeListener: (event, hear) => ends[mine]!.get(event)?.delete(hear),
  });
  return [end(0), end(1)];
}

export async function race(way: Way): Promise<Race> {
  const time = clock();
  const spans: Span[] = [];
  const events: { at: number; step: string; what: string }[] = [];
  const work = (of: string, ms: number) => {
    spans.push({ hands: 1, what: 'step', from: time.now, to: time.now + ms, of });
    time.work(ms);
  };
  const bank = async (of: string) => {
    spans.push({ hands: 1, what: 'wait', from: time.now, to: time.now + COST.bank, of });
    await time.wait(COST.bank);
  };

  const chart = flowChart<{ amount: number; card: string; paid: boolean; parcel: string }>('Charge', async (scope) => {
    work('Charge', 2);
    scope.amount = 149;
    work('Charge', 1);
    scope.card = 'ends in 42';
    await bank('Charge');
    scope.paid = true;
  }, 'charge')
    .addFunction('Send', (scope) => {
      work('Send', 2);
      scope.parcel = 'on its way';
    }, 'send')
    .build();

  const executor = new FlowChartExecutor(chart);
  // a quick listener that is told first, only to know when each event happened
  executor.attachScopeRecorder({ id: 'when', onWrite: ({ stageName, key, value }) => void events.push({ at: time.now, step: stageName, what: `${key} = ${written(value)}` }) });
  let count = 0;
  const note = (): Span => ({ hands: way === 'worker' ? 2 : 1, what: 'note', from: time.now, to: time.now + COST.note, of: String((count += 1)) });
  let ends = () => {};
  if (way === 'worker') {
    const [worker, inside] = ports();
    const recorder = workerRecorder({ id: 'slow', worker, hooks: ['onWrite'] });
    listenForRecorderEvents(inside, async () => {
      spans.push(note());
      await time.wait(COST.note);
    });
    executor.attachCombinedRecorder(recorder);
    ends = () => recorder.close();
  } else {
    const slow = { id: 'slow', onWrite: () => { spans.push(note()); time.work(COST.note); } };
    executor.attachScopeRecorder(slow, way === 'deferred' ? { delivery: 'deferred' } : undefined);
  }

  let done = 0;
  await time.run(() => executor.run().then(() => { done = time.now; }));
  await executor.drainObservers();
  ends();
  return { way, spans, events, done, noted: Math.max(...spans.filter(({ what }) => what === 'note').map(({ to }) => to)) };
}
