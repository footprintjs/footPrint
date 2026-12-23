/**
 * output — a mount's way back: run the `outputMapper` over what the child ended with, and commit what it gives.
 *
 * The merge-back is the MOUNT's act, so the mount's frame stages and commits it: its bundle carries the mount's
 * runtimeStageId (R13). A branch or fork-child mount still lands its values where its parent writes.
 */
import type { SettledScopeMapping } from '../../../memory/nativeMountPort.js';
import { createNativeMappingBinding } from '../../../memory/RunFrame.js';
import type { IExecutionRuntime, SubflowResult } from '../../types.js';
import { commitStageWrites } from '../commitStage.js';
import { dropKeptError } from '../keptError.js';
import { type MapperScope, mapperScope } from '../mapperScope.js';
import { writeWhereParentDoes } from '../mountAddress.js';
import { mapperChildOutput, OutputHandoff } from '../outputHandoff.js';
import { mapOutput, mergeOutput } from '../SubflowInputMapper.js';
import type { ChildEnd, ChildRun } from './child.js';
import type { Mount } from './mount.js';

type ChildSnapshot = ReturnType<IExecutionRuntime['getSnapshot']>;

/** What came of the merge-back. A failure is told by the mount's exit, after the sub-flow's result is filed. */
export interface MergedBack {
  readonly handoff?: SubflowResult['outputHandoff'];
  /** Boxed, like the child's: a mapper may throw any value. */
  readonly failure?: { readonly error: unknown };
}

/** Merge the child's output back into the parent's state, and note that the child has settled. */
export function mergeBack(
  mount: Mount,
  child: ChildRun,
  { traverser, output, failure }: ChildEnd,
  ended: ChildSnapshot,
): MergedBack {
  const { deps, options, parent, settlement, policy, explanation } = mount;
  mount.capture?.settled(options, child.address, ended.commitLog.length, failure !== undefined, output != null);
  if (failure && options?.outputMapper) explanation?.mark('outputHandoff', 'missing-child');
  if (failure || !(settlement?.childSettled(traverser) ?? true) || !options?.outputMapper) return {};
  // Open until the merge-back is committed: the commit is where a value the mapper returned is
  // copied, and a getter inside it may still read the parent's state then.
  let parentView: MapperScope<unknown> | undefined;
  let handoff: OutputHandoff | undefined;
  let settledScope: SettledScopeMapping | undefined;
  let landedHandoff: SubflowResult['outputHandoff'];
  try {
    writeWhereParentDoes(parent);
    // Before the merge: an object is merged into what the key holds, so a result under the key of an old error
    // would become part of that error, and go away with it.
    dropKeptError(parent);
    settledScope = settlement?.prepareSettledScope?.(output, child.runtime, mount.childFrame, ended.sharedState);
    const preparation = settledScope?.preparation ?? settlement?.preparation;
    parentView = mapperScope(parent, 'outputMapper', preparation);
    // A TypedScope stage returns nothing, so the mapper gets the child's state: all of it, and it selects what the
    // parent sees. A shallow copy, so the live heap is not aliased.
    // Redaction: the merge-back writes through the mount's frame, whose funnel asks the run's rule. A key the policy
    // names, or one marked inside the child, is scrubbed in the PARENT's log and mirror too (9.19.0).
    const childOutput = settledScope ? undefined : output ?? { ...ended.sharedState };
    handoff = openHandoff(mount, child, ended);
    handoff?.watchWrites(parent);
    const history = deps.executionRuntime.executionHistory;
    const parentCommitIdx = handoff ? history.length ?? history.list().length : 0;
    const noteEscape = policy.nestedReadTracking
      ? child.runtime.rootStageContext.capture?.explanation?.noteUntrackedNestedRead
      : undefined;
    const mapped = mapOutput(
      mapperChildOutput(childOutput, output != null, handoff, noteEscape, settledScope),
      parentView.scope,
      options,
      policy.redaction,
      createNativeMappingBinding(mount.frame),
      preparation,
    );
    landMerge(mount, mapped);
    if (handoff) {
      const landed = deps.executionRuntime.lastHandoffCommit?.();
      if (landed?.idx === parentCommitIdx) landedHandoff = handoff.finish(landed, parentCommitIdx);
      else explanation?.mark('outputHandoff', 'missing-evidence');
    } else if (policy.captureOutputHandoff) {
      explanation?.mark('outputHandoff', 'missing-evidence');
    }
    explanation?.handoff('outputHandoff', landedHandoff);
  } catch (error: unknown) {
    explanation?.mark('outputHandoff', 'capture-failed', 'failed');
    return { failure: { error } };
  } finally {
    settledScope?.close();
    handoff?.close();
    parentView?.close();
  }
  return { handoff: landedHandoff };
}

/** Write what the mapper gave and commit it: all of it, or nothing. */
function landMerge({ parent, options, settlement }: Mount, mapped: Record<string, unknown> | undefined): void {
  try {
    if (mapped) mergeOutput(mapped, parent, options);
    if (settlement) settlement.commit();
    else commitStageWrites(parent);
  } catch (error: unknown) {
    // A value that cannot be stored is still staged here, and the mount's exit commit, which lands the mount's own error,
    // would throw on it again. What the mappers READ stays: the walk back from that error follows it.
    parent.takeBackWrites([...Object.keys(mapped ?? {}), ...(parent.catchError ? [parent.catchError.into] : [])]);
    throw error;
  }
}

/** Which of the child's reads each merged value came from, when the run records it and both logs have an address. */
function openHandoff(mount: Mount, child: ChildRun, ended: ChildSnapshot): OutputHandoff | undefined {
  const { policy, runtimeStageId } = mount;
  if (!policy.captureOutputHandoff || !child.parentAddress || !child.address || !runtimeStageId) return undefined;
  return new OutputHandoff(
    child.parentAddress,
    child.address,
    runtimeStageId,
    ended.commitLog.length,
    policy.redaction,
  );
}
