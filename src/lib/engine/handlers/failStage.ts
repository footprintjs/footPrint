/**
 * failStage — what the engine does when a stage throws, in one place.
 *
 * Either way what the stage wrote is committed (a failed stage's writes land). A pause is then told to `onPause`: it
 * is control flow, not an error. Anything else is recorded, served under the run's redaction, and told to `onError`
 * and the logger. The caller rethrows the ORIGINAL value: that is what `run()` rejects with.
 *
 * WHY the event is told before the logger: the logger is the app's own code, and one that throws (a `JSON.stringify` of
 * an error that holds itself) must not take the event, and the narrative's error line, with it.
 */
import type { AttemptCategory } from '../../attempt/types.js';
import type { StageContext } from '../../memory/StageContext.js';
import { isPauseSignal } from '../../pause/types.js';
import type { StageNode } from '../graph/StageNode.js';
import type { TraversalContext } from '../narrative/types.js';
import type { HandlerDeps } from '../types.js';
import { commitStageWrites } from './commitStage.js';
import { servedPause } from './servedPause.js';
import { captureStageFailure, loggableStageError, recordStageError } from './stageError.js';

type Reporters = Pick<HandlerDeps, 'logger' | 'narrativeGenerator'>;
type Named = Pick<StageNode, 'id' | 'name'>;

/** A stage function threw: a pause ends as a pause, anything else as a failure. */
export function endThrownStage(
  deps: Reporters,
  node: Named,
  context: StageContext,
  branchPath: string | undefined,
  traversalContext: TraversalContext | undefined,
  thrown: unknown,
): void {
  if (!isPauseSignal(thrown)) return failStage(deps, node, context, branchPath, traversalContext, thrown);
  commitStageWrites(context);
  deps.narrativeGenerator.onPause(
    node.name,
    node.id,
    servedPause(context, thrown.pauseData),
    thrown.subflowPath,
    traversalContext,
  );
}

/** The stage failed. `known` is the failure's category when the caller knows it and the error alone does not say. */
export function failStage(
  deps: Reporters,
  node: Named,
  context: StageContext,
  branchPath: string | undefined,
  traversalContext: TraversalContext | undefined,
  error: unknown,
  known?: AttemptCategory,
): void {
  // Before the commit: a commit observer must not change what the failure is classed as.
  captureStageFailure(context, error, false, known);
  commitStageWrites(context);
  const served = recordStageError(context, error);
  deps.narrativeGenerator.onError(node.name, served.message, served.structuredError, traversalContext);
  deps.logger.error(`Error in pipeline (${branchPath}) stage [${node.name}]:`, {
    error: loggableStageError(context, error),
  });
}
