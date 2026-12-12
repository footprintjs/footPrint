import type { CaptureEnvelope, CapturePolicy } from '../../capture/envelope.js';
import type { OverflowPolicy } from '../../observer-queue/ring.js';
type QueuePolicy = { capture?: CapturePolicy; overflow?: OverflowPolicy };

/** Internal capability. Ordinary recorders have no access to the transport. */
export interface WorkerBinding {
  validate(applied: QueuePolicy, requested?: QueuePolicy): void;
  deliver(event: CaptureEnvelope): void | Promise<void>;
}

// A spread or another package copy can carry the marker. Only the original
// instance in the local WeakMap has a transport. The marker can only refuse.
export const workerClaim = Symbol.for('footprintjs.worker-recorder');
export const workerBindings = new WeakMap<object, WorkerBinding>();
