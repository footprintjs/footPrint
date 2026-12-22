/**
 * output — a mount's way back: run the `outputMapper` over what the child ended with, and commit what it gives.
 *
 * The merge-back is the MOUNT's act, so the mount's frame stages and commits it: its bundle carries the mount's
 * runtimeStageId (R13). A branch or fork-child mount still lands its values where its parent writes.
 */
import type { SettledScopeMapping } from '../../../memory/nativeMountPort.js';
import { createNativeMappingBinding } from '../../../memory/RunFrame.js';
import type { IExecutionRuntime, SubflowResult } from '../../types.js';
import { dropKeptError } from '../keptError.js';
import { type MapperScope, mapperScope } from '../mapperScope.js';
import { writeWhereParentDoes } from '../mountAddress.js';
import { mapperChildOutput, OutputHandoff } from '../outputHandoff.js';
import { recordBoundaryError } from '../stageError.js';
import { applyOutputMapping } from '../SubflowInputMapper.js';
import type { ChildEnd, ChildRun } from './child.js';
import type { Mount } from './mount.js';

type ChildSnapshot = ReturnType<IExecutionRuntime['getSnapshot']>;

/**
 * Merge the child's output back into the parent's state, and note that the child has settled. A mapper that throws is
 * logged, and the run goes on.
 */
export function mergeBack(
  mount: Mount,
  child: ChildRun,
  { traverser, output, failure }: ChildEnd,
  ended: ChildSnapshot,
): SubflowResult['outputHandoff'] {
  const { deps, options, parent, settlement, policy, explanation } = mount;
  mount.capture?.settled(options, child.address, ended.commitLog.length, failure !== undefined, output != null);
  if (failure && options?.outputMapper) explanation?.mark('outputHandoff', 'missing-child');
  if (failure || !(settlement?.childSettled(traverser) ?? true) || !options?.outputMapper) return undefined;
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
    applyOutputMapping(
      mapperChildOutput(childOutput, output != null, handoff, noteEscape, settledScope),
      parentView.scope,
      parent,
      options,
      policy.redaction,
      createNativeMappingBinding(mount.frame),
      preparation,
    );

    (settlement ?? parent).commit();
    if (handoff) {
      const landed = deps.executionRuntime.lastHandoffCommit?.();
      if (landed?.idx === parentCommitIdx) landedHandoff = handoff.finish(landed, parentCommitIdx);
      else explanation?.mark('outputHandoff', 'missing-evidence');
    } else if (policy.captureOutputHandoff) {
      explanation?.mark('outputHandoff', 'missing-evidence');
    }
    explanation?.handoff('outputHandoff', landedHandoff);
  } catch (error: unknown) {
    // A merge-back that failed to commit (an uncloneable value) leaves its writes staged on the mount's frame, and the
    // mount's exit commit would throw them again, outside this catch. So they are dropped. A linear mount's frame is
    // left as it always was.
    if (settlement || (parent.branchId && parent.parent)) parent.discardStaged();
    explanation?.mark('outputHandoff', 'capture-failed', 'failed');
    const retained = recordBoundaryError(parent, error, 'outputMapperError');
    deps.logger.error(`Error in outputMapper for subflow (${mount.subflowId}):`, { error: retained });
  } finally {
    settledScope?.close();
    handoff?.close();
    parentView?.close();
  }
  return landedHandoff;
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
