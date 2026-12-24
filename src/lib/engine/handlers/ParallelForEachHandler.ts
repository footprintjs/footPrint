import type { FanoutObservation } from '../../capture/subflowCapability.js';
import { subflowCaptureFor } from '../../capture/subflowCapability.js';
/**
 * ParallelForEachHandler — dynamic fan-out: one branch per item, branch COUNT
 * decided at runtime from the payload.
 *
 * Design: docs/design/execution-control.md (D1 + D2). Round B builds exactly
 * that document.
 *
 * ## What this handler does NOT invent
 *
 * Almost everything here is existing machinery, wired together:
 *
 * - **Each branch is a generated SUBFLOW.** Its path segment is
 *   `<parentStageId>~<index>` (see `ids/branchSegment.ts`) — a subflowPath
 *   segment in the grammar that already ships, NOT a new delimiter class. So a
 *   branch gets, for free: a fresh isolated `ExecutionRuntime` (branches cannot
 *   corrupt each other's in-flight state), the inputMapper seam for feeding the
 *   item in, and — the point of the whole design — `parseRuntimeStageId`,
 *   `causalChain`, `sliceForKey` and `forwardSliceForKey` reading branch
 *   commits with ZERO changes, because the id shape IS the shipped shape.
 * - **The fan-out itself is `ChildrenExecutor`.** That is what makes the
 *   failure policy "Parallel's existing failure policy" rather than a second
 *   one: `failFast` (the first failure stops the other branches), otherwise best effort.
 *   It also fires `onFork` + `onStageExecuted('fork')` and bubbles a
 *   `PauseSignal` out of a branch, all unchanged.
 *
 * ## The laws this handler owns
 *
 * **Order is items order.** Results are assembled by index from the fan-out's
 * keyed results, never by completion order, and land as ONE array write on the
 * parent — so `into[i]` is always branch `i`'s result no matter which branch
 * finished first. A failed branch (best-effort mode) leaves `undefined` in its
 * slot; which branch failed is not reported here, because that gap is
 * pre-existing in the parallel fan-out and not this feature's to widen.
 *
 * **maxBranches truncates, and says so.** Items past the ceiling do not run.
 * The truncation is recorded in the stage's own commit-visible log and as a
 * flow message — bounded execution, stated, never silent.
 *
 * **concurrency spreads the branches over time.** It never drops one. A branch
 * whose turn has not come has no memory, no events and no execution id yet;
 * `ChildrenExecutor` starts it when another has ended (`inTurn.ts`).
 *
 * **Branch charts are re-registered on EVERY visit.** The generated segments
 * are stable across loop iterations, and subflow registration is normally
 * first-write-wins — which would mean a looping fan-out silently re-executing
 * iteration 1's branch charts forever, even when the factory returns different
 * charts. This handler overwrites instead. Per-iteration results stay
 * addressable through the mount's `runtimeStageId` key, exactly as they do for
 * a hand-authored looping subflow.
 *
 * **Event order.** `onStageStart` → the `items` read → `onFork` → branches →
 * the ordered-array write → `onStageEnd` → `onCommit`. The stage's own commit
 * therefore lands AFTER its `onFork`, which is the one place a stage's commit
 * follows its fan-out event — unavoidable and honest: the result is not
 * knowable until the branches settle.
 *
 * **A stage that fails still leaves its bundle.** Two failures, two laws that
 * already ship:
 *
 * - The stage's OWN work fails — the `items` selector throws or returns
 *   something that is not an array, `branch()` throws or hands back something
 *   that is not a chart, the results cannot be written or committed. That is
 *   the linear stage's error path, unchanged: commit what was staged, then
 *   `onError` for this stage, then the original value is rethrown (no
 *   `onStageEnd`: the stage did not end).
 * - A BRANCH fails (`failFast`, or a reached depth cap). The branch's own
 *   stage already reported it and the fan-out adopted its ownership
 *   (`ChildrenExecutor`), so this stage commits and passes the error on, as a
 *   subflow mount does for an inner failure. It is not reported a second time
 *   under this stage's name, unless the stage keeps it (`catchError`): then it
 *   is, with the key it is kept under, and the run goes on. The other branches
 *   have ended by then, so this stage's bundle is the last of the fan-out.
 *   If that commit itself fails (the `items` selector staged a value nothing
 *   can clone), the commit failure is this stage's own: it is reported under
 *   this stage's name and is what the run rejects with (`commitStage`).
 *
 * A branch's pause is control flow. It passes through with the items that still
 * wait and what the finished ones gave (`batchItem.ts · pausedBatch`). What the
 * `items` selector wrote is committed then, as at any stage that pauses: the
 * items are not picked again. The resume ends this stage: once every item has
 * its answer, the stage runs again with the results it is handed
 * ({@link ParallelForEachHandler.landing}). It then picks no items and starts no
 * branches. Everything after that is the code of a run: one write, one commit,
 * the same failure rules.
 *
 * `interrupt()` inside the `items` selector is refused by name: the selector is not a stage
 * function, so there is no stage for a resume to re-run. `catchError` does not
 * keep that refusal: a question nobody was asked must not pass for a failure.
 */
import { buildBranchSegment } from '../../ids/branchSegment.js';
import { pendingPlace } from '../../memory/markPlaces.js';
import { stageRunFrameFor } from '../../memory/RunFrame.js';
import type { StageContext } from '../../memory/StageContext.js';
import { refuseQuestion } from '../../pause/refusedQuestion.js';
import { isPauseSignal } from '../../pause/types.js';
import { unwrapHandles } from '../../reactive/handles.js';
import { bindComponentScope } from '../../recorder/ComponentRunControl.js';
import { createProtectedScope } from '../../scope/protection/createProtectedScope.js';
import type { ScopeRuntimeTarget } from '../../scope/runtime.js';
import { hasNativeRunTarget, requireScopeRuntime } from '../../scope/runtime.js';
import { type StageNode, copyStageNode } from '../graph/StageNode.js';
import type { TraversalContext } from '../narrative/types.js';
import type { BranchChart, HandlerDeps, NodeResultType, ParallelForEachConfig } from '../types.js';
import { chartOfItem, inputOfItem, mountOfItem, pausedBatch, resultOfItem } from './batchItem.js';
import type { ChildrenExecutor } from './ChildrenExecutor.js';
import { commitStage } from './commitStage.js';
import { failStage } from './failStage.js';
import { dropKeptError, keepError, keepsError, tellKeptError } from './keptError.js';
import { hearRefusals } from './refusedAnswer.js';

/**
 * Traverser-owned operations the handler needs. Passed as functions (not the
 * traverser) so the handler keeps the same no-back-reference shape as every
 * other handler in this directory.
 */
export interface ParallelForEachHooks<TOut = any, TScope = any> {
  /** The traverser's `prefixNodeTree`, which calls the one `engine/graph/prefixNodeTree.ts` the builder also uses. */
  prefixNodeTree(node: StageNode<TOut, TScope>, prefix: string): StageNode<TOut, TScope>;
  /** Register (OVERWRITING) a generated branch subflow + its stage functions. */
  registerBranchSubflow(subflowId: string, root: StageNode<TOut, TScope>, chart: BranchChart): void;
  /** Read a completed branch's final shared state, for the `subflowOutput ?? state` fallback. */
  branchSharedState(subflowId: string): Record<string, unknown> | undefined;
  /** Mirror the generated branches into the runtime structure, for visualization. */
  recordBranchStructure(nodeId: string, branches: StageNode<TOut, TScope>[]): void;
}

/** How the branches of a stage ended that a resume goes on with: all of them, or the one failure that ended them. */
export type EndedBranches =
  | { readonly failed: false; readonly count: number; readonly results: Record<string, NodeResultType> }
  | { readonly failed: true; readonly failure: unknown };

export class ParallelForEachHandler<TOut = any, TScope = any> {
  /** The stages of a resume whose branches have ended already. */
  private readonly ended = new WeakMap<StageNode<TOut, TScope>, EndedBranches>();

  constructor(
    private deps: HandlerDeps<TOut, TScope>,
    private childrenExecutor: ChildrenExecutor<TOut, TScope>,
    private hooks: ParallelForEachHooks<TOut, TScope>,
  ) {}

  /**
   * `node` for a resume whose branches have `ended`: the same stage, which only puts the results in place. `next` runs
   * after it. A copy, so a loop that comes back finds the stage of the chart, and fans out again.
   */
  landing(
    node: StageNode<TOut, TScope>,
    next: StageNode<TOut, TScope> | undefined,
    ended: EndedBranches,
  ): StageNode<TOut, TScope> {
    const copy = copyStageNode(node);
    copy.next = next;
    this.ended.set(copy, ended);
    return copy;
  }

  /** Put the items of a step that a resume goes on inside of in the structure the run shows. No branch is made here. */
  showItems(node: StageNode<TOut, TScope>, count: number): void {
    const mounts = Array.from({ length: count }, (_, index) => mountOfItem(node, index, {}));
    this.hooks.recordBranchStructure(node.id, mounts);
  }

  /**
   * Run the fan-out to completion and commit the ordered results.
   * Returns the results array (the stage's output), or nothing when the stage failed and kept its error (`catchError`).
   */
  async run(
    node: StageNode<TOut, TScope>,
    context: StageContext,
    branchPath: string | undefined,
    traversalContext: TraversalContext,
  ): Promise<unknown[] | undefined> {
    const config = node.parallelForEach as ParallelForEachConfig<unknown, TScope>;

    const ended = this.ended.get(node);
    const policy = context.getPolicy();
    // What it watches is the picking and the branches, and a resume does neither here.
    const observer = ended ? undefined : subflowCaptureFor(policy);
    const capture = observer?.beginFanout(this.deps.executionRuntime, context);
    let results: unknown[];
    let branchCount = 0;
    // True while the branches run: what escapes then is a BRANCH's failure, not this stage's own.
    let inBranches = false;
    /** Ends the hold on the names a selected read marked, once both values have landed or never will. */
    let releaseNames: (() => void) | undefined;
    try {
      // Same scope construction StageRunner performs, protection included: this
      // stage has no user function, but `items(scope)` IS user code, so its reads
      // are tracked and a stray assignment inside it is caught by the same
      // protection every other stage gets. (TypedScope brings its own proxy.)
      const rawScope = this.deps.scopeFactory(context, node.name, this.deps.readOnlyContext, this.deps.executionEnv);
      const runtime = requireScopeRuntime(rawScope);
      const scope = runtime.handlesAssignments
        ? rawScope
        : (createProtectedScope(rawScope as object, {
            mode: this.deps.scopeProtectionMode,
            stageName: node.name,
          }) as TScope);
      bindComponentScope(stageRunFrameFor(context), scope);
      hearRefusals(this.deps, context, rawScope, scope);
      runtime.target.notifyStageStart?.();

      if (ended) {
        // The results are handed to this execution. What was read to pick the items is in the record of an earlier one, or
        // of another executor, and nothing leads there from here. So a walk back must say that it may miss something. Not
        // 'args': that says the run's input was read.
        context.markUntrackedSource('silent');
        context.capture?.explanation?.mark('fanoutHandoff', 'interval-incomplete');
        // Told by the branch's own stage, in this leg: the failure is not this stage's own.
        inBranches = ended.failed;
        if (ended.failed) throw ended.failure;
        results = this.collectOrdered(node, ended.count, ended.results);
      } else {
        const selectedBefore = context.selectedReads;
        const stopSelector = observer?.fanout
          ? capture?.observeSelector(hasNativeRunTarget(runtime.target, context))
          : undefined;
        let items: readonly unknown[];
        try {
          items = this.resolveItems(config, scope, node);
        } finally {
          stopSelector?.();
        }
        // The selector may have refused an answer and caught it.
        this.deps.resume?.refusal.check();
        // The items selector is a mapper boundary: what it read becomes each branch's `item`, and the
        // branches' results land under `into`. A selector that READ a selected value hands both the
        // redaction, by name, for the rest of the run (the conservative half of `MapperTaint`).
        //
        // The values land LATER: each `item` as its branch is mounted, the results when the last branch
        // is done. Until then the fan-out holds a place of its own for both names, so nothing a branch
        // deletes in between (its own `item`, or a key of its own named like `into`) can end a mark
        // before the value it stands for is written (`memory/markPlaces.ts`, the law).
        const hidden = context.selectedReads > selectedBefore ? context.getRedactionRule() : undefined;
        const onItsWay = hidden && pendingPlace();
        if (hidden && onItsWay) {
          hidden.mark('item', onItsWay);
          hidden.mark(config.into, onItsWay);
          releaseNames = () => {
            hidden.unmark('item', onItsWay);
            hidden.unmark(config.into, onItsWay);
          };
        }
        const total = items.length;
        branchCount = Math.min(total, config.maxBranches);
        const truncated = total > branchCount;
        capture?.count(total, branchCount);

        context.addLog('parallelForEach', {
          items: total,
          branches: branchCount,
          maxBranches: config.maxBranches,
          truncated,
          ...(config.concurrency !== undefined && { concurrency: config.concurrency }),
          into: config.into,
        });
        if (truncated) {
          // Stated, not silent — in the stage's own flow messages AND its logs above.
          context.addFlowDebugMessage(
            'children',
            `maxBranches reached: running ${branchCount} of ${total} items (${total - branchCount} not run)`,
            { count: branchCount },
          );
        }

        if (branchCount === 0) {
          // Zero items = zero branches: no fan-out event, an empty ordered array
          // (onStageExecuted still fires, after the commit below).
          results = [];
        } else {
          const noteEscape = policy.nestedReadTracking
            ? context.capture?.explanation?.noteUntrackedNestedRead
            : undefined;
          const branches = this.buildBranches(node, items, branchCount, capture, noteEscape);
          this.hooks.recordBranchStructure(node.id, branches);

          // The fan-out node handed to ChildrenExecutor is a temp view carrying the
          // generated branches (same shape `executeSelectedChildren` uses for its
          // selected subset) — the shared graph node is never mutated, so a loop
          // revisit regenerates cleanly.
          const forkView = copyStageNode(node);
          forkView.children = branches;
          if (config.failFast !== undefined) forkView.failFast = config.failFast;

          inBranches = true;
          const childResults = await this.childrenExecutor.executeNodeChildren(
            forkView,
            context,
            undefined,
            branchPath,
            traversalContext,
            (finished) => pausedBatch(node, items, branchCount, finished, this.hooks.branchSharedState),
          );
          inBranches = false;

          results = this.collectOrdered(node, branchCount, childResults);
        }
      }

      if (observer?.fanout && hasNativeRunTarget(runtime.target, context)) capture?.watchWrite();
      try {
        this.writeResults(runtime.target, context, config.into, results);
      } finally {
        capture?.close();
      }
      // Both values have landed, and the write funnel noted where: the marks now end with those keys.
      releaseNames?.();
      runtime.target.notifyStageEnd?.();
    } catch (error: unknown) {
      if (!this.endFailed(node, context, branchPath, traversalContext, error, inBranches)) throw error;
      releaseNames?.();
      return undefined;
    }

    dropKeptError(context);
    commitStage(context, this.deps.narrativeGenerator, node.name, traversalContext);
    if (observer?.fanout) capture?.finish(this.deps.executionRuntime.lastHandoffCommit?.());
    // With branches, ChildrenExecutor fired the stage's onStageExecuted (as a
    // fork). With none, or with branches that ended before this leg, nothing did:
    // fire it here, once, after the commit.
    if (branchCount === 0) {
      this.deps.narrativeGenerator.onStageExecuted(node.name, node.description, traversalContext, 'fork');
    }

    return results;
  }

  /**
   * The stage's error path — see "A stage that fails still leaves its bundle"
   * in the file header. Does the run go on? If not, the caller rethrows the original value.
   */
  private endFailed(
    node: StageNode<TOut, TScope>,
    context: StageContext,
    branchPath: string | undefined,
    traversalContext: TraversalContext,
    error: unknown,
    fromBranch: boolean,
  ): boolean {
    // A branch's pause is control flow: nothing is reported here. What the `items` selector wrote lands now, beside the
    // question. Left for the resume it would be lost, because the resume does not pick again.
    if (isPauseSignal(error)) {
      commitStage(context, this.deps.narrativeGenerator, node.name, traversalContext);
      return false;
    }
    if (!fromBranch) return failStage(this.deps, node, context, branchPath, traversalContext, error);
    // Reported by the branch's own stage, ownership already adopted: commit and pass it on, or keep it. A commit that
    // fails here is this stage's own failure, reported as one.
    const kept = keepsError(this.deps, context, error);
    if (kept) keepError(context, error);
    commitStage(context, this.deps.narrativeGenerator, node.name, traversalContext);
    if (kept) tellKeptError(this.deps, node.name, context, traversalContext, error);
    return kept;
  }

  /**
   * Evaluate the items selector against the live scope. A non-array return is
   * a chart bug, not a runtime condition — it fails loudly, naming the stage.
   *
   * The selector reads the typed scope, so what it returns is usually the
   * scope's own array HANDLE (a Proxy bound to the parent stage) and every
   * `items[index]` an element handle. The items are about to cross into
   * branch runtimes — closed over by `branch(item, index)` and seeded as the
   * branch's `item` — so they are taken as VALUES here (`unwrapHandles`,
   * reactive/handles.ts). 9.22.0–9.23.2 seeded the handle itself and every
   * branch over an object item failed at its seed commit (DataCloneError).
   */
  private resolveItems(
    config: ParallelForEachConfig<unknown, TScope>,
    scope: TScope,
    node: StageNode<TOut, TScope>,
  ): readonly unknown[] {
    let selected: unknown;
    try {
      selected = config.items(scope);
    } catch (error: unknown) {
      // Without this the raw signal would reach the caller of run(): it is converted to a pause only at a
      // stage function's boundary, and this selector is not one.
      throw refuseQuestion(
        error,
        () =>
          `[footprint] parallelForEach '${node.id}': interrupt() cannot be called inside the items selector. ` +
          'Ask in a stage before the fan-out',
      );
    }
    const items = unwrapHandles(selected);
    if (items === undefined || items === null) return [];
    if (!Array.isArray(items)) {
      throw new Error(
        `parallelForEach '${node.id}': items() must return an array (got ${typeof items}). ` +
          'Return [] to run zero branches.',
      );
    }
    return items;
  }

  /** Generate one subflow-mount node per branch, registering each branch chart. */
  private buildBranches(
    node: StageNode<TOut, TScope>,
    items: readonly unknown[],
    branchCount: number,
    capture?: FanoutObservation,
    noteEscape?: () => void,
  ): StageNode<TOut, TScope>[] {
    const branches: StageNode<TOut, TScope>[] = [];

    for (let index = 0; index < branchCount; index++) {
      const item = items[index];
      const subflowId = buildBranchSegment(node.id, index);
      if (noteEscape && item !== null && typeof item === 'object') noteEscape();
      const chart = chartOfItem(node, item, index);

      // Same prefixing a lazy subflow gets — the branch's inner ids become
      // `<segment>/<id>`, so its stages address as `<segment>/<id>#<n>`.
      const prefixedRoot = this.hooks.prefixNodeTree(chart.root as StageNode<TOut, TScope>, subflowId);
      this.hooks.registerBranchSubflow(subflowId, prefixedRoot, chart);

      const options = inputOfItem(item, index);
      capture?.register(
        options,
        index,
        subflowCaptureFor(this.deps.executionRuntime.rootStageContext.getPolicy())?.fanout === true,
      );
      branches.push(mountOfItem(node, index, options));
    }

    return branches;
  }

  /**
   * Assemble results in ITEMS order — never completion order.
   *
   * The branch's value is its subflow output, falling back to the branch's
   * final shared state (the TypedScope case, where stage functions return
   * void) — the same `subflowOutput ?? sharedState` rule `SubflowExecutor`
   * applies to an outputMapper.
   */
  private collectOrdered(
    node: StageNode<TOut, TScope>,
    branchCount: number,
    childResults: Record<string, NodeResultType>,
  ): unknown[] {
    const ordered: unknown[] = [];
    for (let index = 0; index < branchCount; index++) {
      const subflowId = buildBranchSegment(node.id, index);
      const entry = childResults[subflowId];
      if (entry === undefined || entry.isError) {
        // Best-effort mode: a failed branch keeps its SLOT (order is items
        // order) with an undefined value. failFast mode never reaches here —
        // the error already rejected the whole stage.
        ordered.push(undefined);
        continue;
      }
      // An item can give a part of its state (`return scope.order`): the value lands, not the scope's own handle.
      ordered.push(unwrapHandles(resultOfItem(entry.result, () => this.hooks.branchSharedState(subflowId))));
    }
    return ordered;
  }

  /**
   * Write the ordered array as ONE value on the parent scope.
   *
   * Use the provider's explicit state-write port, never a user proxy probe.
   * A declared data-only port has no setter; its results go to the frame.
   */
  private writeResults(target: ScopeRuntimeTarget, context: StageContext, into: string, results: unknown[]): void {
    if (target.setValue) {
      target.setValue(into, results);
      return;
    }
    // No facade (hand-rolled scope factory) — write straight to the frame.
    context.setGlobal(into, results);
  }
}
