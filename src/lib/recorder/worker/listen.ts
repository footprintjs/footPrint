import { HOOKS } from '../hooks.js';
import { type RecorderWorkerPort, type WorkerRecorderEvent, ACK, EVENT, isMessage, requirePort } from './protocol.js';

function isEvent(value: unknown): value is WorkerRecorderEvent {
  if (value === null || typeof value !== 'object') return false;
  const e = value as WorkerRecorderEvent;
  return (
    Number.isSafeInteger(e.seq) &&
    e.seq >= 0 &&
    typeof e.method === 'string' &&
    Object.hasOwn(HOOKS, e.method) &&
    typeof e.channel === 'string' &&
    Object.hasOwn(HOOKS[e.method].on, e.channel) &&
    typeof e.runId === 'string' &&
    typeof e.runtimeStageId === 'string' &&
    typeof e.capturedAt === 'number' &&
    Object.hasOwn(e, 'payload')
  );
}

const listening = new WeakSet<RecorderWorkerPort>();

/**
 * In the worker, consume messages one at a time in posting order. Resolve only after the
 * work you want acknowledged. A rejected handler reports failure without returning its error.
 * The disposer stops accepting messages. Already accepted work may still finish.
 */
export function listenForRecorderEvents(
  port: RecorderWorkerPort | null,
  handle: (event: WorkerRecorderEvent) => void | Promise<void>,
): () => void {
  requirePort(port);
  if (typeof handle !== 'function') throw new TypeError('Supply a worker event handler');
  if (listening.has(port)) throw new Error('Only one recorder listener can own a port');
  let tail = Promise.resolve();
  const receive = (message: unknown) => {
    if (!isMessage(message, EVENT)) return;
    const { id, event } = message;
    tail = tail.then(async () => {
      let ok = false;
      try {
        if (isEvent(event)) {
          await handle(event);
          ok = true;
        }
      } catch {
        // Report only the outcome. An exception may contain application data.
      }
      try {
        port.postMessage({ type: ACK, id, ok });
      } catch {
        // A disconnected sender will observe exit or its acknowledgement deadline.
      }
    });
  };
  port.on('message', receive);
  listening.add(port);
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    port.removeListener('message', receive);
    // This dedicated port cannot start a second tail while old handlers settle.
  };
}
