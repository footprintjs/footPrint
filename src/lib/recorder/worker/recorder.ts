import type { CombinedRecorder } from '../CombinedRecorder.js';
import { type HookName, HOOKS } from '../hooks.js';
import { workerBindings, workerClaim } from './binding.js';
import type { RecorderWorkerPort, WorkerRecorderStats } from './protocol.js';
import { connect } from './transport.js';

export interface WorkerRecorderOptions {
  /** The name of this recorder. */
  readonly id: string;
  /**
   * The thread, only for this recorder.
   *
   * Supply a dedicated worker. Keep your own error listener until exit and terminate it at shutdown.
   */
  readonly worker: RecorderWorkerPort;
  /**
   * The moments that the recorder wants to hear.
   *
   * Only deliver these methods. onError selects flow errors. Scope diagnostics stay local.
   */
  readonly hooks: readonly HookName[];
  /**
   * How many messages may be on their way to the thread at the same time. Without it, that is 64.
   *
   * Messages posted and awaiting a reply, across all runs. Default 64.
   */
  readonly maxPending?: number;
  /**
   * How many events may wait while the thread is busy. Without it, that is 4,096.
   *
   * Events held on the sending side while the worker is at `maxPending`, in order.
   * One flush hands over a whole burst before any reply can arrive, so this is what
   * lets a burst larger than `maxPending` through. Past it an event is refused and
   * counted. Default 4096. `0` refuses as soon as the worker is full.
   */
  readonly maxWaiting?: number;
  /**
   * How long the thread may be silent before it counts as lost, in milliseconds. Without it, that is 30 seconds.
   *
   * No reply for this long while a message is outstanding closes this transport and
   * fails outstanding work. Each reply restarts it. Default 30 seconds.
   */
  readonly timeoutMs?: number;
}

export type WorkerRecorder = CombinedRecorder & {
  readonly delivery: 'deferred';
  stats(): WorkerRecorderStats;
  /** Stop accepting events and reject outstanding replies. Does not terminate the worker. */
  close(): void;
};

/**
 * Runs a recorder on a thread of its own, so that heavy work does not hold up the flow.
 *
 * Construct an opt-in observer. Pass it directly to attachCombinedRecorder before the run.
 */
export function workerRecorder(options: WorkerRecorderOptions): WorkerRecorder {
  const { id, worker, hooks, maxPending = 64, timeoutMs = 30_000, maxWaiting = 4096 } = options;
  if (typeof id !== 'string' || !id.trim()) throw new TypeError('Supply a non-empty worker recorder id');
  if (!Array.isArray(hooks) || !hooks.length) throw new TypeError('Choose at least one worker recorder hook');
  const selected = new Set<string>();
  for (const hook of hooks) {
    if (typeof hook !== 'string' || !Object.hasOwn(HOOKS, hook))
      throw new TypeError('Choose a supported recorder hook');
    selected.add(hook);
  }
  const { send, stats, close } = connect(worker, maxPending, timeoutMs, maxWaiting);
  // Own hook names opt into the normal capture taps. Out-of-band diagnostics (including
  // direct recorder error callbacks) are not captured envelopes and must never be posted.
  const recorder = { id, delivery: 'deferred' as const, stats, close, [workerClaim]: true };
  for (const hook of selected) Object.defineProperty(recorder, hook, { value: () => undefined, enumerable: true });
  workerBindings.set(recorder, {
    validate(applied, requested) {
      if (stats().closed) throw new Error('Attach a fresh worker recorder');
      if (applied.capture === 'ref' || requested?.capture === 'ref')
        throw new TypeError("Worker delivery requires 'clone' or 'summary' capture");
      if (applied.overflow === 'block' || requested?.overflow === 'block')
        throw new TypeError("Worker delivery needs ordered overflow. Choose 'drop-oldest' or 'sample'.");
      if (requested?.capture !== undefined && applied.capture !== requested.capture)
        throw new TypeError('Worker capture must match the shared dispatcher policy');
    },
    deliver(event) {
      // The scope diagnostic can carry an arbitrary exception from another observer.
      if (event.channel === 'scope' && event.method === 'onError') return;
      return selected.has(event.method) ? send(event) : undefined;
    },
  });
  return Object.freeze(recorder);
}
