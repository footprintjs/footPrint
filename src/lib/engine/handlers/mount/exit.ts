/** exit — a mount's way out: file the child's result, tell the observers, and commit the mount's own last bundle. */
import { nativeStopPort } from '../../nativeStopPort.js';
import type { IExecutionRuntime, SubflowResult } from '../../types.js';
import { commitStageWrites } from '../commitStage.js';
import { dropKeptError, keepError, keepsError, tellKeptError } from '../keptError.js';
import { writeWhereParentDoes } from '../mountAddress.js';
import { propagateMountedBreak } from '../mountBreak.js';
import { createChildTreeContext, serveCompletedChild } from '../servedSubflowResults.js';
import type { BreakFlag } from '../types.js';
import type { ChildEnd, ChildRun } from './child.js';
import { endFailedMapper } from './failedMapper.js';
import type { Mount } from './mount.js';
import type { MergedBack } from './output.js';

/** With `propagateBreak`, a break inside the child breaks the parent too. What it returns confirms the stop, at the end. */
export function passOnBreak(mount: Mount, { traverser }: ChildEnd, breakFlag: BreakFlag): (() => void) | undefined {
  if (!traverser || mount.options?.propagateBreak !== true) return undefined;
  const confirm = nativeStopPort?.propagate(mount.frame, mount.childFrame, breakFlag);
  propagateMountedBreak(traverser.getBreakState(), breakFlag, (reason) =>
    mount.deps.narrativeGenerator.onBreak(mount.subflowName, mount.traversal, reason, mount.subflowId),
  );
  return confirm;
}

/**
 * File the results of the mounts INSIDE this one that have ended, whichever way this one ends: each of them is over, and
 * its own log is closed. After an error a partial result helps to debug. After a pause they are all a snapshot has of
 * them: a resume runs the rest of this mount in a new traversal, which does not run them again.
 */
export function fileInnerResults({ traverser }: ChildEnd, results: Map<string, SubflowResult>): void {
  if (!traverser) return;
  for (const [key, value] of traverser.getSubflowResults()) results.set(key, value);
}

/** What a snapshot shows of this mount. */
export function resultOf(
  mount: Mount,
  child: ChildRun,
  ended: ReturnType<IExecutionRuntime['getSnapshot']>,
  outputHandoff: SubflowResult['outputHandoff'],
): SubflowResult {
  const result: SubflowResult = {
    subflowId: mount.subflowId,
    subflowName: mount.subflowName,
    treeContext: createChildTreeContext(ended, mount.explanation && child.runtime.explainSnapshot?.()),
    parentStageId: mount.parent.getStageId(),
    ...(outputHandoff && { outputHandoff }),
    ...(child.inputHandoff && { inputHandoff: child.inputHandoff }),
  };
  if (mount.definition?.buildTimeStructure) result.pipelineStructure = mount.definition.buildTimeStructure;
  return result;
}

/** File the result, and tell the observers that the sub-flow is left. */
export function fileResult(
  mount: Mount,
  child: ChildRun,
  result: SubflowResult,
  results: Map<string, SubflowResult>,
): void {
  const { subflowId, subflowName, runtimeStageId } = mount;
  const { entryDisclosure, policy, capture } = mount;
  const exitState = serveCompletedChild(result, child.runtime, entryDisclosure, policy.redaction, capture);
  results.set(subflowId, result);
  // Two keys (docs/design/subflow-commit-visibility.md). A LOOPING mount re-enters with the same subflowId, so the
  // path key holds its LAST pass. The mount's runtimeStageId is unique, so under it EVERY pass stays addressable. It
  // always contains '#' and a subflowId never does: they cannot collide, and `listSubflowPaths` leaves '#' keys out.
  if (runtimeStageId && runtimeStageId !== subflowId) results.set(runtimeStageId, result);
  mount.parent.addFlowDebugMessage('subflow', `Exiting ${subflowName} subflow`, { targetStage: subflowId });
  mount.deps.narrativeGenerator.onSubflowExit(subflowName, subflowId, mount.traversal, exitState);
}

/**
 * Commit the mount's EXIT: a continuation of the mount's execution, named as one on the record (9.39.0) so no reader
 * infers it from the log's shape. Then a failure of the child, or of the mount's own `outputMapper`, is kept by the
 * mount, or goes on up as it was thrown.
 */
export function leaveMount(mount: Mount, child: ChildRun, { failure }: ChildEnd, mapper: MergedBack['failure']): void {
  const { deps, parent } = mount;
  const childFailure = child.runtime.rootStageContext.failureState;
  if (mapper) {
    childFailure.complete();
    endFailedMapper(mount, 'outputMapper', mapper.error);
    return;
  }
  if (parent.catchError) writeWhereParentDoes(parent);
  if (!failure) {
    dropKeptError(parent);
    commitStageWrites(parent, 'exit');
    childFailure.complete();
    return;
  }
  if (!keepsError(parent, failure.error, deps.signal)) {
    commitStageWrites(parent, 'exit');
    parent.failureState.adopt(childFailure, failure.error);
    throw failure.error;
  }
  // Ownership first: it names the step inside that failed.
  parent.failureState.adopt(childFailure, failure.error);
  keepError(parent, failure.error);
  commitStageWrites(parent, 'exit');
  tellKeptError(deps, mount.subflowName, parent, mount.traversal, failure.error);
}
