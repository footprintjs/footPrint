/**
 * One lifecycle for the three deferred batching drivers. Adapters supply
 * the deferral mechanism; this module owns each batch from registration
 * through dispatch or refusal, and each child's terminal cleanup.
 * Internal only: the consumer contract remains `types.ts · DetachDriver`.
 */

import type { FlowChart } from '../../builder/types.js';
import { failDriverHandle, registerDriverHandle } from '../driverHandles.js';
import { asError } from '../errors.js';
import type { HandleImpl } from '../handle.js';
import { unregister } from '../registry.js';
import type { ChildRunner } from '../runChild.js';
import type { DetachDriver } from '../types.js';

interface WorkItem {
  readonly child: FlowChart;
  readonly input: unknown;
  readonly handle: HandleImpl;
}

export function createBatchSchedule(
  defer: (flush: () => void) => void,
  runChild: ChildRunner,
): DetachDriver['schedule'] {
  let pending: WorkItem[] | undefined;

  // Taking a batch retires its callback and releases its captured inputs.
  // A callback captured by a scheduler that then threw must never take
  // a newer batch. Retire BEFORE children/error formatting can re-enter.
  function take(batch: WorkItem[]): WorkItem[] {
    if (pending !== batch) return [];
    pending = undefined;
    return batch.splice(0);
  }

  return (child, input, refId) => {
    const handle = registerDriverHandle(refId);
    const item = { child, input, handle };
    if (pending) {
      pending.push(item);
      return handle;
    }

    const batch = [item];
    pending = batch;
    try {
      defer(() => {
        // Start siblings in order without awaiting them. Reentrant
        // scheduling belongs to a fresh batch with its own callback.
        for (const work of take(batch)) {
          executeOne(work, runChild).then(undefined, undefined);
        }
      });
    } catch (error) {
      const refused = take(batch);
      if (refused.length > 0) {
        const failure = asError(error);
        for (const work of refused) {
          failDriverHandle(work.handle, failure);
        }
      }
    }
    return handle;
  };
}

async function executeOne({ handle, child, input }: WorkItem, runChild: ChildRunner): Promise<void> {
  handle._markRunning();
  try {
    handle._markDone(await runChild(child, input));
  } catch (error) {
    handle._markFailed(asError(error));
  } finally {
    unregister(handle.id);
  }
}
