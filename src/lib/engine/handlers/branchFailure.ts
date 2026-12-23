/**
 * branchFailure — a branch of a fork or selector failed: may the run go on without it, and who is told.
 *
 * One place for the two walks that ask: a fan-out that runs its branches (`ChildrenExecutor`), and a resume that goes
 * on inside one of them (`resumedBranch.ts`). `catchError` asks {@link endsTheRun} too (`keptError.ts`).
 */
import type { StageContext } from '../../memory/StageContext.js';
import { isRefusedAnswer } from '../../pause/refuseAnswer.js';
import type { StageNode } from '../graph/StageNode.js';
import type { TraversalContext } from '../narrative/types.js';
import type { HandlerDeps } from '../types.js';
import { isRefusedQuestion } from './refusedQuestion.js';
import { loggableStageError, servedStageError } from './stageError.js';
import { isTraversalDepthError } from './TraversalDepthError.js';

/**
 * A reached depth cap is a RUN failure, never a branch's result: the branch never ran, so there is nothing to record.
 * So is a question that nobody could be asked: kept, it would be lost. And so is an answer that its step refused
 * (`refuseAnswer`): kept, it would close the question.
 */
export function endsTheRun(error: unknown): boolean {
  return isTraversalDepthError(error) || isRefusedQuestion(error) || isRefusedAnswer(error);
}

/** Tell the logger, and name a throttling error as an event (R9). `frame`: the branch's own. */
export function reportBranchFailure(
  deps: HandlerDeps,
  branch: Pick<StageNode, 'id' | 'name'>,
  frame: StageContext,
  error: unknown,
  traversalContext: TraversalContext | undefined,
): void {
  deps.logger.info(`TREE PIPELINE: executeNodeChildren - Error for id: ${branch.id}`, {
    error: loggableStageError(frame, error),
  });
  if (!deps.throttlingErrorChecker?.(error)) return;
  deps.narrativeGenerator.onThrottled?.(branch.name, branch.id, servedStageError(frame, error), traversalContext);
}
