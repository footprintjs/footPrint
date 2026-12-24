/**
 * ChildrenExecutor — Parallel fan-out via Promise.allSettled.
 *
 * Responsibilities:
 * - Execute all children in parallel (fork pattern), or a few at a time when a per-item fan-out says so (`inTurn.ts`)
 * - Execute selected children based on selector output (multi-choice)
 * - Name a child's throttling error as an `onThrottled` flow event (9.39.0)
 * - Aggregate results into { childId: { result, isError } }
 */

import type { StageContext } from '../../memory/StageContext.js';
import { isRefusedQuestion } from '../../pause/refusedQuestion.js';
import type { PauseSignal } from '../../pause/types.js';
import { isPauseSignal } from '../../pause/types.js';
import type { Selector, StageNode } from '../graph/StageNode.js';
import type { TraversalContext } from '../narrative/types.js';
import type { HandlerDeps, NodeResultType } from '../types.js';
import { asBranchTable, settledBranches } from './branchTables.js';
import { commitStageWrites } from './commitStage.js';
import { inTurn } from './inTurn.js';
import { selectionProblem } from './selectionProblem.js';
import { loggableStageError, retainChildResult, servedStageError } from './stageError.js';
import { raceAbort } from './StageRunner.js';
import { type SiblingStop, refuseFailedFanOut, refuseStopped, siblingStop, stopSignalOf } from './stopSignal.js';
import { isTraversalDepthError } from './TraversalDepthError.js';
import type { ExecuteNodeFn } from './types.js';

export type { ExecuteNodeFn };

/**
 * The ONE pause a fan-out raises when several of its children paused (9.28.0).
 *
 * Only one question is asked at a time, so the FIRST child's pause (child
 * order) is the one raised; every other child's pause — and any pause already
 * waiting behind it — is queued on it (`PauseSignal.pendingPauses`) and rides
 * the checkpoint as `pendingPauses`. Before 9.28.0 the others were dropped
 * silently: the checkpoint asked one child, and the resume never asked the
 * rest (or, on 9.27.0, re-ran the whole fan-out forever).
 *
 * Every queued entry is relative to the fan-out's level — the same level the
 * first signal is at — so the bubble-up grows them together.
 */
function raisePauses(pauses: readonly PauseSignal[]): PauseSignal {
  const [first, ...others] = pauses;
  for (const other of others) {
    first.addPendingPause(other.toPendingPause());
    for (const waiting of other.pendingPauses) first.addPendingPause(waiting);
  }
  return first;
}

export class ChildrenExecutor<TOut = any, TScope = any> {
  constructor(private deps: HandlerDeps<TOut, TScope>, private executeNode: ExecuteNodeFn<TOut, TScope>) {}

  /**
   * Execute all children in parallel. Each child commits on settle, and the
   * fan-out settles only once every child has — in either error mode:
   *   - default: every child runs to its end, a failed one is a result;
   *   - `failFast`: the first child to fail stops the others (`stopSignal.ts`)
   *     and is what the fan-out rejects with.
   *
   * `tableOf` names the fork or selector when the table returned here is its value, because nothing runs after it.
   * A pause then carries what the finished children gave (`branchTables.ts`).
   */
  async executeNodeChildren(
    node: StageNode<TOut, TScope>,
    context: StageContext,
    parentBreakFlag?: { shouldBreak: boolean },
    branchPath?: string,
    traversalContext?: TraversalContext,
    tableOf?: string,
  ): Promise<Record<string, NodeResultType>> {
    context.captureExtent?.limit('fanout-work-not-attested');
    let breakCount = 0;
    const totalChildren = node.children?.length ?? 0;
    const allChildren = node.children ?? [];

    // Narrative: capture the fan-out
    const childDisplayNames = allChildren.map((c) => c.name);
    this.deps.narrativeGenerator.onFork(node.name, childDisplayNames, traversalContext);
    // Proposal #003: fire onStageExecuted for the fork parent AFTER
    // the specialized event so consumers tracking "did this stage run"
    // work uniformly. Fires BEFORE children execute — matching the
    // "decision made" semantic (the fork's main work is the decision
    // to fan out; children are separate stages with their own lifecycles).
    this.deps.narrativeGenerator.onStageExecuted(node.name, node.description, traversalContext, 'fork');

    // One branch has nobody to stop.
    const siblings: SiblingStop | undefined =
      node.failFast && totalChildren > 1 ? siblingStop(stopSignalOf(context, this.deps.signal)) : undefined;
    // Without a limit every child starts at once, here. With one a child starts when its turn comes, and the work may
    // have been stopped by then: its frame carries that stop, so it is refused before its first stage.
    const limit = node.parallelForEach?.concurrency ?? totalChildren;
    const start: ReturnType<typeof inTurn> = limit < totalChildren ? inTurn(limit) : (work) => work();
    const stop = siblings?.signal ?? (limit < totalChildren ? stopSignalOf(context, this.deps.signal) : undefined);
    const childContexts: StageContext[] = [];
    const childPromises: Promise<NodeResultType>[] = allChildren.map((child) => {
      const childBranchPath = branchPath || child.id;
      const childContext = context.createChild(childBranchPath as string, child.id as string, child.name, child.id);
      if (stop) childContext.stopSignal = stop;
      childContexts.push(childContext);
      const childBreakFlag = { shouldBreak: false };
      const commitChild = (): void => {
        // The settled FRAME owns its repeat commit, even when it replaces a
        // previous error. The parent's run is shared, its stage identity is not.
        commitStageWrites(childContext, 'repeat');
      };

      const updateParentBreakFlag = () => {
        if (childBreakFlag.shouldBreak) breakCount += 1;
        if (parentBreakFlag && breakCount === totalChildren) parentBreakFlag.shouldBreak = true;
      };

      const run = () =>
        this.executeNode(child, childContext, childBreakFlag, childBranchPath)
          .then((result) => {
            // The fan-out's settle commit is a CONTINUATION of the child's
            // execution — named on the record (9.39.0), never inferred.
            commitChild();
            updateParentBreakFlag();
            return { id: child.id!, result, isError: false };
          })
          .catch((error) => {
            // PauseSignal is expected control flow — re-throw immediately.
            if (isPauseSignal(error)) throw error;
            // `failFast`: the first failure stops the others, those that still wait for their turn too.
            siblings?.stop(child.name);
            // A reached depth cap is a RUN failure, never a contained child
            // result: the child never ran, so there is nothing to record.
            if (isTraversalDepthError(error)) throw error;
            // So is a question that could not be asked: contained, it would be lost.
            if (isRefusedQuestion(error)) throw error;
            // The same for a branch stopped before its first stage: it has no execution to name.
            if (childContext.runtimeStageId) commitChild();
            updateParentBreakFlag();
            this.deps.logger.info(`TREE PIPELINE: executeNodeChildren - Error for id: ${child?.id}`, {
              error: loggableStageError(childContext, error),
            });
            // Throttling is telemetry (R9): an event, not a state key. Before
            // 9.39.0 this wrote `monitor.isThrottled` AFTER the child's last
            // commit, so it landed nowhere.
            if (this.deps.throttlingErrorChecker && this.deps.throttlingErrorChecker(error)) {
              const served = servedStageError(childContext, error);
              this.deps.narrativeGenerator.onThrottled?.(child.name, child.id as string, served, traversalContext);
            }
            return { id: child.id!, result: error, isError: true };
          });
      return start(run);
    });

    const childrenResults: Record<string, NodeResultType> = {};
    // Every child that paused, by CHILD index (not settle order) — see raisePauses.
    const pausedAt: (PauseSignal | undefined)[] = [];
    // What the fan-out rejects with, ahead of any pause: under `failFast` the
    // first child to fail (by time), else the first reached depth cap (by index).
    let failure: { error: unknown; index: number } | undefined;

    if (node.failFast) {
      const fail = (index: number, error: unknown): undefined => {
        if (failure) {
          // A sibling this fan-out stopped, or one that failed as well: it must
          // neither replace the first failure nor stay raw in the saved tree.
          childContexts[index].failureState.complete();
          return undefined;
        }
        failure = { error, index };
        context.failureState.adopt(childContexts[index].failureState, error);
        return undefined;
      };
      // Never rejects: the first failure is raised below, once every sibling
      // has ended. A pause is not an error and stops nobody: it settles like a
      // result, so the siblings' writes land before the checkpoint is taken,
      // and a second pausing sibling is seen, not raced past.
      const results = await Promise.all(
        childPromises.map((settling, i) =>
          settling.then(
            (r) => {
              if (r.isError) return fail(i, r.result);
              childContexts[i].failureState.complete();
              return r;
            },
            (error: unknown) => {
              if (!isPauseSignal(error)) return fail(i, error);
              childContexts[i].failureState.complete();
              pausedAt[i] = error;
              return undefined;
            },
          ),
        ),
      );
      siblings?.release();
      for (const r of results) {
        if (r === undefined) continue; // a failed or a paused child
        childrenResults[r.id] = { id: r.id, result: r.result, isError: r.isError ?? false };
      }
    } else {
      // Default: run all children to completion even if some fail
      const settled = await Promise.allSettled(childPromises);
      settled.forEach((s, i) => {
        if (s.status === 'fulfilled') {
          const { id, result, isError } = s.value;
          childrenResults[id] = retainChildResult(childContexts[i], { id, result, isError: isError ?? false });
        } else if (isPauseSignal(s.reason)) {
          // PauseSignal from a child — re-thrown after all children settle.
          pausedAt[i] = s.reason;
        } else {
          failure ??= { error: s.reason, index: i };
        }
      });
      // Contained errors are results, never the run's terminal cause.
      if (failure) context.failureState.adopt(childContexts[failure.index].failureState, failure.error);
      for (const child of childContexts) child.failureState.complete();
    }
    if (failure) throw failure.error;
    // This fan-out ran inside a branch that was stopped meanwhile: its children were cut, so there is no result.
    // Once a sibling of that branch has failed, a question asked here can never be answered: the branch failed too.
    refuseFailedFanOut(context.stopSignal);

    // Re-throw after every child has settled. A cancelled run keeps a question that was already asked.
    const pauses = pausedAt.filter((p): p is PauseSignal => p !== undefined);
    if (pauses.length > 0) {
      const raised = raisePauses(pauses);
      if (tableOf !== undefined) {
        raised.addSettledFanOut({ fanOutId: tableOf, subflowPath: [], branches: settledBranches(childrenResults) });
      }
      throw raised;
    }
    refuseStopped(context.stopSignal);
    // A branch that never got its turn left no trace of its own, so a stopped run gives no result with a hole for it.
    if (childContexts.some((child) => !child.runtimeStageId)) refuseStopped(stop);

    return asBranchTable(childrenResults);
  }

  /**
   * Execute selected children based on selector result.
   * Validates IDs, records selection info, then delegates to executeNodeChildren.
   */
  async executeSelectedChildren(
    selector: Selector,
    children: StageNode<TOut, TScope>[],
    input: any,
    context: StageContext,
    branchPath: string,
    traversalContext?: TraversalContext,
    failFast?: boolean,
  ): Promise<Record<string, NodeResultType>> {
    // Inside a branch that a fail-fast fan-out can stop, a selector that never answers must not hold the fan-out.
    const { stopSignal } = context;
    const selectorResult = await (stopSignal
      ? raceAbort(Promise.resolve(selector(input)), stopSignal)
      : selector(input));
    const selectedIds = Array.isArray(selectorResult) ? selectorResult : [selectorResult];

    context.addLog('selectedChildIds', selectedIds);
    context.addLog('selectorPattern', 'multi-choice');

    if (selectedIds.length === 0) {
      context.addLog('skippedAllChildren', true);
      return {};
    }

    const selectedChildren = children.filter((c) => selectedIds.includes(c.id!));

    // Validate all IDs exist (fail fast)
    if (selectedChildren.length !== selectedIds.length) {
      const childIds = children.map((c) => c.id);
      const missing = selectedIds.filter((id) => !childIds.includes(id));
      const errorMessage = `Selector returned ${selectionProblem(selectedIds, missing)}. Available: ${childIds.join(
        ', ',
      )}`;
      this.deps.logger.error(`Error in pipeline (${branchPath}):`, { error: errorMessage });
      context.addError('selectorError', errorMessage);
      throw new Error(errorMessage);
    }

    const skippedIds = children.filter((c) => !selectedIds.includes(c.id!)).map((c) => c.id);
    if (skippedIds.length > 0) {
      context.addLog('skippedChildIds', skippedIds);
    }

    const selectedNames = selectedChildren.map((c) => c.name).join(', ');
    context.addFlowDebugMessage(
      'selected',
      `Running ${selectedNames} (${selectedChildren.length} of ${children.length} matched)`,
      { count: selectedChildren.length, targetStage: selectedChildren.map((c) => c.name) },
    );

    // Narrative: capture the selection
    const selectedDisplayNames = selectedChildren.map((c) => c.name);
    const selectorName = context.stageName || 'selector';
    this.deps.narrativeGenerator.onSelected(selectorName, selectedDisplayNames, children.length, traversalContext);
    // Proposal #003: fire onStageExecuted AFTER the specialized event.
    this.deps.narrativeGenerator.onStageExecuted(selectorName, undefined, traversalContext, 'selector');

    const tempNode: StageNode<TOut, TScope> = {
      name: 'selector-temp',
      id: 'selector-temp',
      children: selectedChildren,
      // Honor the selector node's fan-out error mode (Promise.all vs allSettled).
      failFast,
    };
    return await this.executeNodeChildren(tempNode, context, undefined, branchPath, traversalContext);
  }
}
