/**
 * runAddress.ts — where a frame with a run id writes: the engine's run namespace (C2, a leaf of its own since C4, L4).
 *
 * The record layer never names a namespace: it takes the write ADDRESS as data, a path prefix
 * (`RecordFrame · address`, `SharedMemory · getValue` / `setValue` / `updateValue`, the transaction
 * buffer's `address`). The ENGINE decides it, from the one constant here: a frame with run id `c0`
 * (a fork or selector child takes its own id at the top level) reads and writes at `runs/c0/…`, a
 * frame without one at the root.
 *
 * WHY A LEAF. Two L4 files read the namespace and one imports the other: the frame
 * (`StageContext`, which builds every address) and the redaction verdict (`redaction.ts` — a
 * subflow mapper reading the namespace root reads every namespaced key; the mirror's seed scrubs
 * every namespace). Until C4 the constant sat in `StageContext.ts` and the verdict, then an L2 file,
 * spelled the namespace itself. This file has no runtime imports; `test/architecture/write-address.test.ts`
 * pins it as the one spelling in the record's reach.
 */

import type { RecordFrame } from 'foottrace/write';

/** The key run namespaces sit under — the engine's one spelling of it. */
export const RUN_NAMESPACE = 'runs';

/** The root's address, shared by every frame without a run id (most of them). Never edited. */
const ROOT_ADDRESS: readonly string[] = Object.freeze([]);

/** Where a frame with run id `runId` reads and writes: `['runs', <id>]`, or `[]` (the root) with none. */
export function runAddress(runId: string): readonly string[] {
  return runId ? [RUN_NAMESPACE, runId] : ROOT_ADDRESS;
}

/**
 * Write and read at ANOTHER frame's address (its run namespace) while this
 * frame keeps its own identity on the record — `stage`, `stageId`,
 * `runtimeStageId`, tags. A subflow mount's merge-back is the one caller
 * (`SubflowExecutor · executeSubflow`, R13): the mount frame of a branch or
 * fork child lands its values where its parent writes, as before, and its
 * bundle now names the mount instead of the stage before it. Refused once
 * the frame has staged anything — its buffer's address is fixed then. The
 * decision is the engine's (namespace ids, as since R13); the record frame
 * takes the address it comes to (`RecordFrame · useAddress`).
 */
export function refuseMountRetarget(stageId: string): never {
  throw new Error(`[footprint] StageContext.useAddressOf: '${stageId}' has already staged writes at its own address.`);
}

/**
 * A write may land under a run id or at the root. Restore only the addresses
 * this frame staged, including nested edits. Returning a key to its first-touch
 * value produces no change to apply, even if another frame has since committed.
 */
export function restoreStagedKeys(record: RecordFrame, keys: Iterable<string>): void {
  for (const key of keys) {
    const here = record.at([], key);
    for (const at of here.length > 1 ? [here, [key]] : [here]) {
      if (!record.wasStaged(at)) continue;
      const before = record.baseAt(at.slice(0, -1)) as Record<string, unknown> | undefined;
      const had = before !== undefined && Object.hasOwn(before, key);
      // This is an internal rollback. Hide it from unchangedSets so it cannot
      // become evidence of a user assignment. There is no replay row to mask.
      record.write(at, had ? before[key] : undefined, had ? 'set' : 'delete', { whole: true });
    }
  }
}
