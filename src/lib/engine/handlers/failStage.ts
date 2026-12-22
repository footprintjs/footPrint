/**
 * failStage — what the engine does when a stage throws, in one place.
 *
 * Either way what the stage wrote is committed (a failed stage's writes land). A pause is then told to `onPause`: it
 * is control flow, not an error. Anything else is recorded, served under the run's redaction, and told to `onError`
 * and the logger. The caller rethrows the ORIGINAL value: that is what `run()` rejects with. Unless the step keeps its
 * errors (`catchError`, `keptError.ts`): then the answer here is `true`, and the caller goes on.
 *
 * WHY the event is told before the logger: the logger is the app's own code, and one that throws (a `JSON.stringify` of
 * an error that holds itself) must not take the event, and the narrative's error line, with it.
 */
import type { CommitPhase } from 'foottrace';

import type { AttemptCategory } from '../../attempt/types.js';
import { invalidateFailureReceipt } from '../../errors/failureRetention/index.js';
import type { StageContext } from '../../memory/StageContext.js';
import { isPauseSignal } from '../../pause/types.js';
import type { StageNode } from '../graph/StageNode.js';
import type { TraversalContext } from '../narrative/types.js';
import type { HandlerDeps } from '../types.js';
import { commitStageWrites } from './commitStage.js';
import { keepError, keepsError } from './keptError.js';
import { servedPause } from './servedPause.js';
import { captureStageFailure, loggableStageError, recordStageError } from './stageError.js';

type Reporters = Pick<HandlerDeps, 'logger' | 'narrativeGenerator' | 'signal'>;
type Named = Pick<StageNode, 'id' | 'name'>;

/** A stage function threw: a pause ends as a pause, anything else as a failure. Does the run go on? */
export function endThrownStage(
  deps: Reporters,
  node: Named,
  context: StageContext,
  branchPath: string | undefined,
  traversalContext: TraversalContext | undefined,
  thrown: unknown,
): boolean {
  if (!isPauseSignal(thrown)) return failStage(deps, node, context, branchPath, traversalContext, thrown);
  commitStageWrites(context);
  deps.narrativeGenerator.onPause(
    node.name,
    node.id,
    servedPause(context, thrown.pauseData),
    thrown.subflowPath,
    traversalContext,
  );
  return false;
}

/** What the caller of {@link failStage} knows about the failure, beyond the error. */
export interface FailureDetail {
  /** The failure's category, when the error alone does not say it. */
  readonly category?: AttemptCategory;
  /** What the commit is, when it may not be the first one of this execution. */
  readonly phase?: CommitPhase;
  /**
   * The error may hold values that the step did not read through a scope of its own, such as what a sub-flow ended
   * with. Then no redaction policy can call its text clear, and one that selects anything hides it.
   */
  readonly unknownSources?: boolean;
  /** What the logger is told, in place of the stage's name. */
  readonly headline?: string;
}

/** The stage failed. Does the run go on? */
export function failStage(
  deps: Reporters,
  node: Named,
  context: StageContext,
  branchPath: string | undefined,
  traversalContext: TraversalContext | undefined,
  error: unknown,
  { category, phase, unknownSources, headline }: FailureDetail = {},
): boolean {
  // Before the commit: a commit observer must not change what the failure is classed as.
  captureStageFailure(context, error, false, category);
  if (unknownSources) invalidateFailureReceipt(context.failureState);
  const kept = keepsError(context, error, deps.signal);
  if (kept) keepError(context, error);
  commitStageWrites(context, phase);
  const served = recordStageError(context, error);
  const told = [node.name, served.message, served.structuredError, traversalContext] as const;
  if (kept) deps.narrativeGenerator.onError(...told, context.catchError!.into);
  else deps.narrativeGenerator.onError(...told);
  deps.logger.error(headline ?? `Error in pipeline (${branchPath}) stage [${node.name}]:`, {
    error: loggableStageError(context, error),
  });
  if (kept) context.failureState.release(error);
  return kept;
}
