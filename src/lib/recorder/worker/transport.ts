import type { CaptureEnvelope } from '../../capture/envelope.js';
import { setLongTimeout } from '../../timers/longTimeout.js';
import { isPlainData } from './plainData.js';
import { type RecorderWorkerPort, type WorkerRecorderStats, ACK, EVENT, isMessage, requirePort } from './protocol.js';

// A timed-out worker can still be processing its last batch. Never refill its queue or
// allow a late acknowledgement to redeem another recorder's delivery.
const claimed = new WeakSet<RecorderWorkerPort>();
type Waiter = { resolve: () => void; reject: (error: Error) => void };
type Held = Waiter & { event: CaptureEnvelope };

export function connect(worker: RecorderWorkerPort, maxPending: number, timeoutMs: number, maxWaiting: number) {
  requirePort(worker);
  if (claimed.has(worker)) throw new TypeError('Give each workerRecorder a fresh, dedicated worker');
  if (!Number.isSafeInteger(maxPending) || maxPending < 1)
    throw new RangeError('maxPending must be a positive safe integer');
  if (!Number.isSafeInteger(maxWaiting) || maxWaiting < 0)
    throw new RangeError('maxWaiting must be a non-negative safe integer');
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new RangeError('timeoutMs must be finite and positive');
  // Posted and awaiting a reply, in posting order.
  const pending = new Map<number, Waiter>();
  // Accepted while the worker was at maxPending. A flush hands over a whole burst
  // before any reply can arrive, so room is made here, in order, as replies come.
  const waiting: Held[] = [];
  let next = 0;
  let sent = 0;
  let done = 0;
  let failed = 0;
  let refused = 0;
  let closed = false;
  // One deadline for the next reply, restarted by each one. A worker that keeps
  // answering is healthy however long its backlog; one that stops is not.
  let cancelDeadline: (() => void) | undefined;
  const stats = (): WorkerRecorderStats => ({
    sent,
    done,
    failed,
    refused,
    pending: pending.size,
    waiting: waiting.length,
    closed,
  });

  function watch() {
    cancelDeadline?.();
    cancelDeadline = pending.size ? setLongTimeout(close, timeoutMs, { unref: true }) : undefined;
  }
  function post({ event, resolve, reject }: Held) {
    const id = ++next;
    pending.set(id, { resolve, reject });
    try {
      worker.postMessage({ type: EVENT, id, event });
      sent++;
      if (pending.size === 1) watch();
    } catch {
      pending.delete(id);
      refused++;
      reject(new Error('Worker refused the message. Check the worker and payload.'));
    }
  }
  function settle(id: number, ok: boolean) {
    const item = pending.get(id);
    if (!item) return;
    pending.delete(id);
    if (ok) {
      done++;
      item.resolve();
    } else {
      failed++;
      item.reject(new Error('Worker recorder delivery unconfirmed. Check recorder stats and worker health.'));
    }
  }
  function acknowledge(message: unknown) {
    if (!isMessage(message, ACK) || !Object.hasOwn(message, 'ok') || typeof message.ok !== 'boolean') return;
    if (!pending.has(message.id)) return;
    settle(message.id, message.ok);
    while (pending.size < maxPending && waiting.length) post(waiting.shift() as Held);
    watch();
  }
  const events = ['exit', 'error', 'messageerror', 'close'];
  function close() {
    if (closed) return;
    closed = true;
    cancelDeadline?.();
    cancelDeadline = undefined;
    for (const id of pending.keys()) settle(id, false);
    // Never posted, so the worker did nothing with them: refused, not failed.
    for (const held of waiting.splice(0)) {
      refused++;
      held.reject(new Error('Worker recorder closed. Attach a fresh worker.'));
    }
    worker.removeListener('message', acknowledge);
    for (const name of events) worker.removeListener(name, close);
  }
  function send(event: CaptureEnvelope): Promise<void> {
    const full = pending.size >= maxPending;
    if (closed || (full && waiting.length >= maxWaiting)) {
      refused++;
      throw new Error(
        closed
          ? 'Worker recorder closed. Attach a fresh worker.'
          : 'Worker recorder full. Drain outstanding work or increase maxPending or maxWaiting.',
      );
    }
    return new Promise<void>((resolve, reject) => {
      if (!isPlainData(event.payload)) {
        refused++;
        reject(new Error('Worker refused the message. Check the worker and payload.'));
        return;
      }
      const held = { event, resolve, reject };
      // Keep posting order: nothing overtakes an event that is already waiting.
      if (full || waiting.length) waiting.push(held);
      else post(held);
    });
  }
  claimed.add(worker);
  try {
    worker.on('message', acknowledge);
    for (const name of events) worker.on(name, close);
  } catch (error) {
    close();
    throw error;
  }
  return { send, stats, close };
}
