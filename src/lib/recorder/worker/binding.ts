import type { CaptureEnvelope, CapturePolicy } from '../../capture/envelope.js';
import type { OverflowPolicy } from '../../observer-queue/ring.js';
type QueuePolicy = { capture?: CapturePolicy; overflow?: OverflowPolicy };

/** Internal capability. Ordinary recorders have no access to the transport. */
export interface WorkerBinding {
  validate(applied: QueuePolicy, requested?: QueuePolicy): void;
  deliver(event: CaptureEnvelope): void | Promise<void>;
}

export const workerBindings = new WeakMap<object, WorkerBinding>();
