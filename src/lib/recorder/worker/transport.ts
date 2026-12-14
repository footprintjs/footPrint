import type { CaptureEnvelope } from '../../capture/envelope.js';
import { setLongTimeout } from '../../timers/longTimeout.js';
import { isPlainData } from './plainData.js';
import { type RecorderWorkerPort, type WorkerRecorderStats, ACK, EVENT, isMessage, requirePort } from './protocol.js';

// A timed-out worker can still be processing its last batch. Never refill its queue or
// allow a late acknowledgement to redeem another recorder's delivery.
const claimed = new WeakSet<RecorderWorkerPort>();
type Pending = { cancel: () => void; resolve: () => void; reject: (error: Error) => void };

export function connect(worker: RecorderWorkerPort, maxPending: number, timeoutMs: number) {
  requirePort(worker);
  if (claimed.has(worker)) throw new TypeError('Give each workerRecorder a fresh, dedicated worker');
  if (!Number.isSafeInteger(maxPending) || maxPending < 1)
    throw new RangeError('maxPending must be a positive safe integer');
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new RangeError('timeoutMs must be finite and positive');
  const pending = new Map<number, Pending>();
  let next = 0;
  let sent = 0;
  let done = 0;
  let failed = 0;
  let refused = 0;
  let closed = false;
  const stats = (): WorkerRecorderStats => ({ sent, done, failed, refused, pending: pending.size, closed });

  function settle(id: number, ok: boolean) {
    const item = pending.get(id);
    if (!item) return;
    pending.delete(id);
    item.cancel();
    if (ok) {
      done++;
      item.resolve();
    } else {
      failed++;
      item.reject(new Error('Worker recorder delivery unconfirmed. Check recorder stats and worker health.'));
    }
  }
  function acknowledge(message: unknown) {
    if (isMessage(message, ACK) && Object.hasOwn(message, 'ok') && typeof message.ok === 'boolean')
      settle(message.id, message.ok);
  }
  const events = ['exit', 'error', 'messageerror', 'close'];
  function close() {
    if (closed) return;
    closed = true;
    for (const id of pending.keys()) settle(id, false);
    worker.removeListener('message', acknowledge);
    for (const name of events) worker.removeListener(name, close);
  }
  function send(event: CaptureEnvelope): Promise<void> {
    if (closed || pending.size >= maxPending) {
      refused++;
      throw new Error(
        closed
          ? 'Worker recorder closed. Attach a fresh worker.'
          : 'Worker recorder full. Drain outstanding work or increase maxPending.',
      );
    }
    const id = ++next;
    return new Promise<void>((resolve, reject) => {
      const cancel = setLongTimeout(close, timeoutMs, { unref: true });
      pending.set(id, { cancel, resolve, reject });
      try {
        if (!isPlainData(event.payload)) throw new TypeError();
        worker.postMessage({ type: EVENT, id, event });
        sent++;
      } catch {
        cancel();
        pending.delete(id);
        refused++;
        reject(new Error('Worker refused the message. Check the worker and payload.'));
      }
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
