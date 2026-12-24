/**
 * FlowChartBuilder — Fluent API for constructing flowchart execution graphs.
 *
 * Builds StageNode trees and SerializedPipelineStructure (JSON) in tandem.
 * Not standalone: `build()` attaches the runner's `makeRunnable` methods.
 *
 * The builder creates two parallel structures:
 * 1. StageNode tree — runtime graph with embedded functions
 * 2. SerializedPipelineStructure — JSON-safe structure for visualization
 *
 * The execute() convenience method is intentionally omitted —
 * it belongs in the runner layer (Phase 5).
 */

import { declareRetryLoopBudget } from '../attempt/retryLoopContext.js';
import { budgetRefusal, budgetWarning, timeBudget } from '../budget/index.js';
import { refuseDetachCapture } from '../capture/subflowCapability.js';
import { isDevMode } from '../devMode.js';
import { prefixNodeTree } from '../engine/graph/prefixNodeTree.js';
import { inTurnProblem } from '../engine/handlers/inTurn.js';
import type { ParallelForEachConfig, RetryPolicy, ScopeFactory, StageTouches } from '../engine/types.js';
import { type CatchErrorConfig, type CatchErrorSite, catchErrorSite } from '../errors/caughtError.js';
import { type IdPosition, refuseReservedId } from '../ids/reservedIds.js';
import { nativeMountPort } from '../memory/nativeMountPort.js';
import { assertCompilerBranch, stageCompilerFor } from '../memory/stageCompilerReceiver.js';
import type { PausableHandler } from '../pause/types.js';
import type { TypedScope } from '../reactive/types.js';
import { type RunnableFlowChart, chartToMermaid, makeRunnable } from '../runner/RunnableChart.js';
import { mergeEagerStageMap, mountEagerSubflow } from './eagerSubflowMount.js';
import { applyCatchError, applyRetryPolicy, applyTouches } from './effectDeclarations.js';
import { startFlowChart } from './flowChartSeed.js';
import { applyOutsideInputs, applyTags } from './namedDeclarations.js';
import type { RetryLoopOptions } from './retryLoop.js';
import { appendRetryLoop } from './retryLoop.js';
import type { StructureEdgeKind, StructureRecorder } from './structure/StructureRecorder.js';
import { StructureRecorderDispatcher } from './structure/StructureRecorderDispatcher.js';
import { subflowMountNode, subflowMountSpec } from './subflowMountShape.js';
import { type TypedStageFunction, createTypedScopeFactory } from './typedFlowChart.js';
import type {
  FlowChart,
  FlowChartOptions,
  FlowChartSpec,
  ILogger,
  SerializedPipelineStructure,
  SimplifiedParallelSpec,
  StageFunction,
  StageNode,
  StreamHandlers,
  StreamLifecycleHandler,
  StreamTokenHandler,
  SubflowMountOptions,
  SubflowResolver,
} from './types.js';

// ─────────────────────────────────────────────────────────────────────────────
// Internal helpers
// ─────────────────────────────────────────────────────────────────────────────

const fail = (msg: string): never => {
  throw new Error(`[FlowChartBuilder] ${msg}`);
};

type StageDeclarationOptions = Pick<FlowChartOptions, 'retry' | 'touches' | 'tags' | 'outsideInputs'>;
type BranchStageOptions = Readonly<StageDeclarationOptions>;
/** A step may keep its error. A decider, a selector and a function of a fan-out may not, and are told why. */
type StepDeclarationOptions = StageDeclarationOptions & Pick<FlowChartOptions, 'catchError'>;

/** Apply in declaration order. A rejected policy must not even read the later options. */
function applyStageDeclarations(
  node: StageNode,
  spec: SerializedPipelineStructure,
  options: Readonly<StepDeclarationOptions> | undefined,
  where: string,
  site: CatchErrorSite,
): void {
  applyRetryPolicy(node, spec, options?.retry, where);
  applyTouches(node, spec, options?.touches, where);
  applyCatchError(node, spec, options?.catchError, where, site);
  applyNamedDeclarations(node, spec, options, where);
}

/** A mount has no stage function to retry. It keeps the failure of the chart it runs, and carries the names. */
function applyMountDeclarations(
  node: StageNode,
  spec: SerializedPipelineStructure,
  options: SubflowMountOptions | undefined,
  where: string,
): void {
  applyCatchError(node, spec, options?.catchError, where, 'step');
  applyNamedDeclarations(node, spec, options, where);
}

function applyNamedDeclarations(
  node: StageNode,
  spec: SerializedPipelineStructure,
  options: Pick<BranchStageOptions, 'tags' | 'outsideInputs'> | undefined,
  where: string,
): void {
  applyTags(node, spec, options?.tags, where);
  applyOutsideInputs(node, spec, options?.outsideInputs, where);
}

/**
 * The builder's ONE id refusal (F7, R5): every id door calls it once, before
 * the id lands anywhere. The rule lives beside the grammar —
 * `ids/reservedIds.ts · refuseReservedId`: `#` and `/` are refused in
 * every id (they are the runtimeStageId grammar's delimiters), `~` in a
 * `'segment'` id (a subflow id or a `parallelForEach` id — see below).
 *
 * Doors (one call each): `start`, `startSelector`, `addFunction`,
 * `addStreamingFunction`, `addPausableFunction`, `addDeciderFunction`,
 * `addSelectorFunction`, `addListOfFunction` (each child), `addParallelForEach`,
 * every subflow mount (`assertSubflowIdAllowed`) and every decider/selector
 * branch (`BranchCursor · admit`). `addDetachAndForget` /
 * `addDetachAndJoinLater` and `addBranchList` delegate to one of these.
 * Never called by the prefixer or a store — those hold ids that carry the
 * delimiters on purpose.
 */
const admitId = (what: string, id: string, position: IdPosition): void => {
  const refusal = refuseReservedId(what, id, position);
  if (refusal !== undefined) fail(refusal);
};

/**
 * Refuse the reserved characters in a user-authored SUBFLOW id.
 *
 * A subflow id IS a path segment in `runtimeStageId`, which is the same
 * position `addParallelForEach` generates its branch segments into. A
 * hand-authored id carrying the marker could therefore collide with a
 * generated branch — and, because this codebase deliberately tolerates
 * id-collision classes (loop-ref stubs), such a collision would not crash. It
 * would silently mis-attribute a trace, which is worse. So the marker is
 * refused at BUILD time, on NEW charts only: a chart that was legal before
 * 9.14.0 and does not use the marker behaves byte-identically.
 *
 * Called at every user-authored subflow-id entry point. Stage ids elsewhere
 * keep `~` (they occupy the `stageId` position, never the `subflowPath`
 * position, so they cannot collide with a segment) but, since 9.37.0, not `#`
 * or `/` — see `admitId`. (`addParallelForEach`'s own id is the one other
 * `'segment'` id, refused at that method.) Design: docs/design/execution-control.md.
 */
const assertSubflowIdAllowed = (id: string): void => admitId('subflow id', id, 'segment');

// ─────────────────────────────────────────────────────────────────────────────
// BranchCursor — what DeciderList and SelectorFnList share (F7)
// ─────────────────────────────────────────────────────────────────────────────

/** Which dispatcher a {@link BranchCursor} adds branches under. */
type BranchKind = 'decider' | 'selector';

/**
 * The branch-adding mechanics of a decider or a selector — ONE implementation,
 * composed by {@link DeciderList} and {@link SelectorFnList} (until 9.36.0 each
 * list carried its own copy of all four branch kinds and `end()`).
 *
 * Owns: the branch-id ledger (duplicate + reserved-character refusal in one
 * `admit`), the node/spec pair each branch kind builds, the structure events,
 * and the closing `finish`. The lists keep only what differs: a decider's
 * `{ loopTo }` / `loopTo()` / `setDefault`, and the type each method returns.
 */
class BranchCursor<TOut, TScope> {
  readonly branchIds = new Set<string>();
  private readonly branchDescInfo: Array<{ id: string; description?: string }> = [];

  constructor(
    private readonly kind: BranchKind,
    readonly b: FlowChartBuilder<TOut, TScope>,
    readonly curNode: StageNode<TOut, TScope>,
    readonly curSpec: SerializedPipelineStructure,
    readonly parentDescriptionParts: string[],
    private readonly parentStageDescriptions: Map<string, string>,
    private readonly reservedStepNumber: number,
    private readonly description?: string,
  ) {}

  /**
   * A dispatcher is defined ONCE. `finish` flags its node, and from then on
   * the node's branches, its `branchIds` and its `onDeciderComplete` are
   * final. A list held past `.end()` could re-open it — a second `end()`
   * appended another `'default'` clone, fired a second completion and wrote a
   * second description line; a late branch or `loopTo` changed a node whose
   * `branchIds` were already published. This is the one same-node refusal.
   * The guard that `addDeciderFunction` / `addSelectorFunction` carried until
   * 10.0.1 read the PREVIOUS node's flags instead, and so refused a dispatcher
   * that follows a dispatcher — a chain, which is a new node at its `next`.
   */
  assertOpen(action: string): void {
    this.b._refuseIfSealed(action);
    if (this.curNode.deciderFn || this.curNode.selectorFn) {
      fail(`cannot ${action}: ${this.kind} '${this.curNode.name}' was already closed by end()`);
    }
  }

  /** The one branch-id door: a closed dispatcher, a duplicate, then the reserved characters (R5). */
  private admit(id: string, position: IdPosition): void {
    this.assertOpen(`add branch '${id}'`);
    if (this.branchIds.has(id)) fail(`duplicate ${this.kind} branch id '${id}' under '${this.curNode.name}'`);
    if (position === 'segment') assertSubflowIdAllowed(id);
    else admitId('branch id', id, 'stage');
    this.branchIds.add(id);
  }

  /** The one branch a decider runs is a step like any other. The branches of a selector run side by side. */
  private functionSite(): CatchErrorSite {
    return this.kind === 'decider' ? 'step' : 'parallel function';
  }

  /** Append the branch's node + spec and fire its stage and decision-branch edge. */
  private attach(node: StageNode<TOut, TScope>, spec: SerializedPipelineStructure, id: string): void {
    this.curNode.children = this.curNode.children || [];
    this.curNode.children.push(node);
    this.curSpec.children = this.curSpec.children || [];
    this.curSpec.children.push(spec);
    // L7.3 — branch: stage + decision-branch edge keyed by id.
    this.b._fireStageAddedFromSubBuilder(spec);
    this.b._fireEdgeAddedFromSubBuilder(this.curSpec.id, spec.id, 'decision-branch', id);
  }

  functionBranch(
    id: string,
    name: string,
    fn: StageFunction<TOut, TScope> | undefined,
    description: string | undefined,
    options: Readonly<StepDeclarationOptions> | undefined,
  ): { node: StageNode<TOut, TScope>; spec: SerializedPipelineStructure } {
    this.admit(id, 'stage');

    const node: StageNode<TOut, TScope> = { name: name ?? id, id, branchId: id };
    if (description) node.description = description;
    if (fn) {
      node.fn = fn;
    }
    this.b._registerStage(id, fn);

    const spec: SerializedPipelineStructure = { name: name ?? id, id, type: 'stage' };
    if (description) spec.description = description;
    applyStageDeclarations(node, spec, options, `addFunctionBranch('${id}')`, this.functionSite());

    this.attach(node, spec, id);
    this.branchDescInfo.push({ id, description });
    return { node, spec };
  }

  pausableBranch(
    id: string,
    name: string,
    handler: PausableHandler<TScope>,
    description: string | undefined,
    options: Readonly<StepDeclarationOptions> | undefined,
  ): { node: StageNode<TOut, TScope>; spec: SerializedPipelineStructure } {
    this.admit(id, 'stage');

    const node: StageNode<TOut, TScope> = {
      name: name ?? id,
      id,
      branchId: id,
      fn: handler.execute as StageFunction<TOut, TScope>,
      isPausable: true,
      resumeFn: handler.resume,
    };
    if (description) node.description = description;
    this.b._addToMap(id, handler.execute as StageFunction<TOut, TScope>);

    const spec: SerializedPipelineStructure = { name: name ?? id, id, type: 'stage', isPausable: true };
    if (description) spec.description = description;
    applyStageDeclarations(node, spec, options, `addPausableFunctionBranch('${id}')`, this.functionSite());

    this.attach(node, spec, id);
    this.branchDescInfo.push({ id, description });
    return { node, spec };
  }

  subflowBranch(
    id: string,
    subflow: FlowChart<any, any>,
    mountName: string | undefined,
    options: SubflowMountOptions | undefined,
  ): void {
    stageCompilerFor(this.b);
    this.admit(id, 'segment');

    const subflowName = mountName || id;
    this.b._mountSubflow(id, `addSubFlowChartBranch('${id}')`, subflow, () =>
      this.placeSubflowBranch(id, subflow, subflowName, options),
    );
  }

  /** The branch mount's own node + spec, placed under the decider/selector (see `_mountSubflow`). */
  private placeSubflowBranch(
    id: string,
    subflow: FlowChart<any, any>,
    subflowName: string,
    options: SubflowMountOptions | undefined,
  ): StageNode<TOut, TScope> {
    const node = subflowMountNode<TOut, TScope>(id, subflowName, options, true);

    const spec = subflowMountSpec(id, subflowName, { subflowStructure: subflow.buildTimeStructure });
    // STRUCTURE-ONLY convergence override (see `_fireNextEdgeFromParent` +
    // `SubflowMountOptions.convergeAt`): this branch's convergence edge points at
    // `convergeAt` (a DOWNSTREAM stage) instead of the shared next stage — e.g. a
    // `tools` slot that bypasses `messageAPI` to pair with its output at
    // `call-llm`. Visualization-only: NO runtime join barrier (data rides scope).
    // Carried on the spec so the edge-firing chokepoint can read it.
    if (options?.convergeAt) spec.convergeAt = options.convergeAt;

    applyMountDeclarations(node, spec, options, `addSubFlowChartBranch('${id}')`);

    this.attach(node, spec, id);
    this.branchDescInfo.push({ id });
    this.b._fireSubflowMountedFromSubBuilder(id, subflowName, id, false, subflow.buildTimeStructure);
    return node;
  }

  lazySubflowBranch(
    id: string,
    resolver: SubflowResolver,
    mountName: string | undefined,
    options: SubflowMountOptions | undefined,
  ): void {
    this.admit(id, 'segment');
    this.b._claimFreshId(id, `addLazySubFlowChartBranch('${id}')`);

    const subflowName = mountName || id;

    // Store resolver on the node — NO eager tree cloning
    const node = subflowMountNode<TOut, TScope>(id, subflowName, options, true, { subflowResolver: resolver });

    // Spec stub — no subflowStructure (lazy). The lazy subflow's
    // internals will be shaped at resolution time.
    const spec = subflowMountSpec(id, subflowName, { isLazy: true });

    applyMountDeclarations(node, spec, options, `addLazySubFlowChartBranch('${id}')`);

    this.attach(node, spec, id);
    this.branchDescInfo.push({ id });
    this.b._fireSubflowMountedFromSubBuilder(id, subflowName, id, true);
  }

  /**
   * Close the dispatcher: validate the branches, flag the node, describe it,
   * and fire `onDeciderComplete`. A decider passes its `setDefault` id (the
   * synthetic `'default'` clone is appended AFTER `branchIds` is taken, so only
   * user-specified branches are listed); a selector has no default.
   */
  finish(defaultId?: string): FlowChartBuilder<TOut, TScope> {
    this.assertOpen('call end() again');
    const kind = this.kind;
    const children = this.curNode.children;
    if (!children || children.length === 0) {
      throw new Error(`[FlowChartBuilder] ${kind} at '${this.curNode.name}' requires at least one branch`);
    }

    // Validate that every branch with no embedded fn is resolvable from the stageMap
    for (const child of children) {
      if (!child.fn && child.id && !child.isSubflowRoot && !child.subflowResolver) {
        const hasInMap = this.b._stageMapHas(child.id) || this.b._stageMapHas(child.name);
        if (!hasInMap) {
          throw new Error(
            `[FlowChartBuilder] ${kind} branch '${child.id}' under '${this.curNode.name}' has no function — ` +
              `provide a fn argument to addFunctionBranch('${child.id}', ...)`,
          );
        }
      }
    }

    // A default names one of THIS decider's branches. One that names none would
    // leave no 'default' child while `onDeciderComplete` still reported it.
    const defaultChild = defaultId === undefined ? undefined : children.find((c) => c.id === defaultId);
    if (defaultId !== undefined && defaultChild === undefined) {
      fail(
        `setDefault('${defaultId}') under '${this.curNode.name}' names no branch of this ${kind} — ` +
          `pass the id of a branch added to it (branches: ${[...this.branchIds].join(', ')})`,
      );
    }

    if (kind === 'decider') this.curNode.deciderFn = true;
    else this.curNode.selectorFn = true;

    this.curSpec.branchIds = children
      .map((c) => c.id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    this.curSpec.type = kind;
    if (kind === 'selector') this.curSpec.hasSelector = true;

    if (defaultChild) children.push({ ...defaultChild, id: 'default', branchId: 'default' });

    if (this.reservedStepNumber > 0) {
      const label = this.curNode.name;
      const branchIdList = this.branchDescInfo.map((b) => b.id).join(', ');
      const mainLine =
        kind === 'decider'
          ? this.description
            ? `${this.reservedStepNumber}. ${label} — ${this.description} (branches: ${branchIdList})`
            : `${this.reservedStepNumber}. ${label} — Decides between: ${branchIdList}`
          : this.description
          ? `${this.reservedStepNumber}. ${label} — ${this.description}`
          : `${this.reservedStepNumber}. ${label} — Selects from: ${branchIdList}`;
      this.parentDescriptionParts.push(mainLine);

      if (this.description) {
        this.parentStageDescriptions.set(this.curNode.name, this.description);
      }

      for (const branch of this.branchDescInfo) {
        if (branch.description) this.parentDescriptionParts.push(`   → ${branch.id}: ${branch.description}`);
        if (branch.description) this.parentStageDescriptions.set(branch.id, branch.description);
      }
    }

    // L7.3 — fire `onDeciderComplete` so consumers can trust no more
    // branches will arrive. Branch iteration order = addition order = Set
    // insertion order. Selectors have no default branch.
    if (kind === 'decider') {
      this.b._fireDeciderCompleteFromSubBuilder(this.curSpec.id, 'decider', [...this.branchIds], defaultId);
    } else {
      this.b._fireDeciderCompleteFromSubBuilder(this.curSpec.id, 'selector', [...this.branchIds]);
    }
    return this.b;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// DeciderList
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fluent helper returned by addDeciderFunction to add branches.
 * `end()` sets `deciderFn = true` — the fn IS the decider.
 */
export class DeciderList<TOut = any, TScope = any> {
  private readonly cursor: BranchCursor<TOut, TScope>;
  private defaultId?: string;

  constructor(
    builder: FlowChartBuilder<TOut, TScope>,
    curNode: StageNode<TOut, TScope>,
    curSpec: SerializedPipelineStructure,
    parentDescriptionParts: string[] = [],
    parentStageDescriptions: Map<string, string> = new Map(),
    reservedStepNumber = 0,
    deciderDescription?: string,
  ) {
    this.cursor = new BranchCursor(
      'decider',
      builder,
      curNode,
      curSpec,
      parentDescriptionParts,
      parentStageDescriptions,
      reservedStepNumber,
      deciderDescription,
    );
    nativeMountPort.compilerBranch?.(this, builder);
  }

  /**
   * Adds a way with one step in it.
   *
   * @param id - The id that a rule names in `then`.
   * @param name - The name of the branch, as a person reads it.
   * @param fn - What the branch does: a function that gets the scope.
   * @param description - What the branch is for, in a sentence.
   * @param options - More about the branch, such as `retry`, `tags` or `loopTo`.
   */
  addFunctionBranch(
    id: string,
    name: string,
    fn?: StageFunction<TOut, TScope>,
    description?: string,
    /** `{ loopTo }` declares this branch loops back to an already-declared
     *  stage — the loop is SOURCED FROM THIS BRANCH (not the decider).
     *  `{ retry }` gives THIS BRANCH's stage a declarative retry policy;
     *  `{ catchError }` keeps its error in state and goes on;
     *  `{ tags }` and `{ outsideInputs }` attach names to the branch. */
    options?: Readonly<StepDeclarationOptions> & {
      /** The step to go back to after this branch. */
      readonly loopTo?: string;
    },
  ): DeciderList<TOut, TScope> {
    const { node, spec } = this.cursor.functionBranch(id, name, fn, description, options);
    if (options?.loopTo) this._applyBranchLoop(node, spec, options.loopTo);
    return this;
  }

  /**
   * Adds a way with one step in it that can stop and wait for an answer.
   *
   * Add a pausable stage as a decider branch.
   *
   * When this branch is chosen, the handler's `execute` runs. If it returns
   * data, the pipeline pauses. On resume, `handler.resume` runs with the
   * human's input. If `execute` returns void, the stage continues normally
   * (conditional pause).
   *
   * @param id - The id that a rule names in `then`.
   * @param name - The name of the branch, as a person reads it.
   * @param handler - The two functions of the step, as for `addPausableFunction()`: `execute` asks, and `resume` gets
   *   the answer.
   * @param description - What the branch is for, in a sentence.
   * @param options - More about the branch, such as `retry`, `tags` or `loopTo`.
   */
  addPausableFunctionBranch(
    id: string,
    name: string,
    handler: PausableHandler<TScope>,
    description?: string,
    /** `{ loopTo }` declares this branch loops back to an already-declared
     *  stage — the loop is SOURCED FROM THIS BRANCH (not the decider).
     *  `{ retry }` gives THIS BRANCH's `execute` half a retry policy (the
     *  `resume` half runs without it — a different function, a different
     *  contract); `{ catchError }` keeps the error of either half in state and goes on;
     *  `{ tags }` and `{ outsideInputs }` attach names to the branch. */
    options?: Readonly<StepDeclarationOptions> & {
      /** The step to go back to after this branch. */
      readonly loopTo?: string;
    },
  ): DeciderList<TOut, TScope> {
    const { node, spec } = this.cursor.pausableBranch(id, name, handler, description, options);
    if (options?.loopTo) this._applyBranchLoop(node, spec, options.loopTo);
    return this;
  }

  /**
   * Adds a way with a whole flow in it.
   *
   * @param id - The id that a rule names in `then`.
   * @param subflow - The inner flow, already built.
   * @param mountName - Its name here, as a person reads it. Without it, that is the `id`.
   * @param options - What goes in and what comes out, as for `addSubFlowChartNext()`.
   */
  addSubFlowChartBranch(
    id: string,
    subflow: FlowChart<any, any>,
    mountName?: string,
    options?: SubflowMountOptions,
  ): DeciderList<TOut, TScope> {
    assertCompilerBranch(this);
    this.cursor.subflowBranch(id, subflow, mountName, options);
    return this;
  }

  /**
   * Adds a way with a whole flow in it that is fetched only when it is picked.
   *
   * @param id - The id that a rule names in `then`.
   * @param resolver - Returns the inner flow, or a promise of it.
   * @param mountName - Its name here, as a person reads it. Without it, that is the `id`.
   * @param options - What goes in and what comes out, as for `addSubFlowChartNext()`.
   */
  addLazySubFlowChartBranch(
    id: string,
    resolver: SubflowResolver,
    mountName?: string,
    options?: SubflowMountOptions,
  ): DeciderList<TOut, TScope> {
    this.cursor.lazySubflowBranch(id, resolver, mountName, options);
    return this;
  }

  addBranchList(
    branches: Array<{
      id: string;
      name: string;
      fn?: StageFunction<TOut, TScope>;
    }>,
  ): DeciderList<TOut, TScope> {
    for (const { id, name, fn } of branches) {
      this.addFunctionBranch(id, name, fn);
    }
    return this;
  }

  /**
   * Names the way to take when no branch has the id that the step returned.
   *
   * `end()` refuses an id that names no branch of this decider.
   *
   * @param id - The id of that branch.
   */
  setDefault(id: string): DeciderList<TOut, TScope> {
    this.cursor.assertOpen(`setDefault('${id}')`);
    this.defaultId = id;
    return this;
  }

  /**
   * Lets the branch you just added go back to an earlier step.
   *
   * Attach a loop-back edge to the LAST-added branch, so the loop is sourced
   * from THAT branch node (e.g. `'tool-calls' → loopTo('context')`) rather than
   * from the decider. The chart then reads honestly: the decider splits into a
   * looping branch `[ToolCalls → back to Context]` and a terminating branch
   * `[Final → end]`, instead of a single loop hanging off the decider.
   *
   * No engine change is needed: the runtime runs the chosen branch and then
   * follows that branch node's OWN `next` — and a `next` flagged `isLoopRef`
   * routes back to the target exactly like the decider's own loop does. This
   * method just lets the builder express what the engine already supports.
   *
   * Targets the branch added immediately before this call (chain it right after
   * the branch's `addFunctionBranch`/`addPausableFunctionBranch`/
   * `addSubFlowChartBranch`). Mirrors `FlowChartBuilder.loopTo` validation.
   *
   * Works on a SUBFLOW branch too: the branch node carries both its subflow
   * resolver AND the loop-back `next` — they coexist safely (the runtime runs
   * the subflow, then follows the loop ref). The target must be a stage already
   * declared BEFORE the decider (e.g. an upstream `context`); branch ids and the
   * synthetic `'default'` clone are NOT valid loop targets.
   *
   * @param stageId - The id of the step to go back to.
   */
  loopTo(stageId: string): DeciderList<TOut, TScope> {
    this.cursor.assertOpen(`loopTo('${stageId}')`);
    const children = this.cursor.curNode.children;
    const specChildren = this.cursor.curSpec.children;
    if (!children || children.length === 0 || !specChildren || specChildren.length === 0) {
      fail(`loopTo('${stageId}') called before any branch was added under '${this.cursor.curNode.name}'`);
    }
    // fail() throws, so children/specChildren are non-empty here.
    this._applyBranchLoop(children![children!.length - 1]!, specChildren![specChildren!.length - 1]!, stageId);
    return this;
  }

  /**
   * Decorate ONE branch node/spec with a loop-back edge to `stageId`. Shared by
   * the positional `loopTo()` (which targets the last-added branch) AND the
   * per-branch `{ loopTo }` option on `addFunctionBranch` /
   * `addPausableFunctionBranch`. Either way the loop
   * SOURCE is the branch — so visualizers read `tool-calls → context`, never
   * `Route → context`. Validates the target is a stage declared BEFORE the
   * decider (branch ids / the synthetic 'default' clone are not valid targets).
   */
  private _applyBranchLoop(
    branchNode: StageNode<TOut, TScope>,
    branchSpec: SerializedPipelineStructure,
    stageId: string,
  ): void {
    if (branchSpec.loopTarget) fail(`loopTo already defined on branch '${branchSpec.id}'`);
    if (branchNode.next) {
      fail(`cannot set loopTo on branch '${branchSpec.id}' — it already has a continuation`);
    }
    this.cursor.b._assertLoopTarget(
      stageId,
      `loopTo('${stageId}') target not found — a branch loop must target a stage ` +
        "declared BEFORE the decider (branch ids and the synthetic 'default' branch " +
        'are not valid loop targets; did you pass a stage name instead of an id?)',
    );

    branchNode.next = { name: stageId, id: stageId, isLoopRef: true };
    branchSpec.loopTarget = stageId;
    branchSpec.next = { name: stageId, id: stageId, type: 'loop', isLoopReference: true };

    // Branch-scoped description — attribute the loop to the branch, not the
    // decider (parentDescriptionParts is the decider's description context).
    this.cursor.parentDescriptionParts.push(`   → branch '${branchSpec.id}' loops back to ${stageId}`);

    // Fire the loop back-edge SOURCED FROM THE BRANCH so visualizers read
    // `tool-calls → context`, not `Route → context`.
    this.cursor.b._fireLoopEdgeAddedFromSubBuilder(branchSpec.id, stageId);
  }

  /** Ends the list of ways. What you add next comes after the fork. */
  end(): FlowChartBuilder<TOut, TScope> {
    return this.cursor.finish(this.defaultId);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SelectorFnList (scope-based selector — mirrors DeciderList)
// ─────────────────────────────────────────────────────────────────────────────

export class SelectorFnList<TOut = any, TScope = any> {
  private readonly cursor: BranchCursor<TOut, TScope>;

  constructor(
    builder: FlowChartBuilder<TOut, TScope>,
    curNode: StageNode<TOut, TScope>,
    curSpec: SerializedPipelineStructure,
    parentDescriptionParts: string[] = [],
    parentStageDescriptions: Map<string, string> = new Map(),
    reservedStepNumber = 0,
    selectorDescription?: string,
  ) {
    this.cursor = new BranchCursor(
      'selector',
      builder,
      curNode,
      curSpec,
      parentDescriptionParts,
      parentStageDescriptions,
      reservedStepNumber,
      selectorDescription,
    );
    nativeMountPort.compilerBranch?.(this, builder);
  }

  /**
   * Adds a way with one step in it.
   *
   * @param id - The id that a rule names in `then`.
   * @param name - The name of the branch, as a person reads it.
   * @param fn - What the branch does: a function that gets the scope.
   * @param description - What the branch is for, in a sentence.
   * @param options - More about the branch, such as `retry` or `tags`.
   */
  addFunctionBranch(
    id: string,
    name: string,
    fn?: StageFunction<TOut, TScope>,
    description?: string,
    /** `{ retry }` gives THIS BRANCH's stage a declarative retry policy;
     *  `{ tags }` and `{ outsideInputs }` attach names to the branch. */
    options?: BranchStageOptions,
  ): SelectorFnList<TOut, TScope> {
    this.cursor.functionBranch(id, name, fn, description, options);
    return this;
  }

  /**
   * Adds a way with one step in it that can stop and wait for an answer.
   *
   * Add a pausable stage as a selector branch.
   *
   * When this branch is selected, the handler's `execute` runs. If it returns
   * data, the pipeline pauses. On resume, `handler.resume` runs with the
   * human's input. If `execute` returns void, the stage continues normally.
   *
   * @param id - The id that a rule names in `then`.
   * @param name - The name of the branch, as a person reads it.
   * @param handler - The two functions of the step, as for `addPausableFunction()`: `execute` asks, and `resume` gets
   *   the answer.
   * @param description - What the branch is for, in a sentence.
   * @param options - More about the branch, such as `retry` or `tags`.
   */
  addPausableFunctionBranch(
    id: string,
    name: string,
    handler: PausableHandler<TScope>,
    description?: string,
    /** `{ retry }` gives THIS BRANCH's `execute` half a retry policy (the
     *  `resume` half runs without it — a different function, a different
     *  contract); `{ tags }` and `{ outsideInputs }` attach names to the branch. */
    options?: BranchStageOptions,
  ): SelectorFnList<TOut, TScope> {
    this.cursor.pausableBranch(id, name, handler, description, options);
    return this;
  }

  /**
   * Adds a way with a whole flow in it.
   *
   * @param id - The id that a rule names in `then`.
   * @param subflow - The inner flow, already built.
   * @param mountName - Its name here, as a person reads it. Without it, that is the `id`.
   * @param options - What goes in and what comes out, as for `addSubFlowChartNext()`.
   */
  addSubFlowChartBranch(
    id: string,
    subflow: FlowChart<any, any>,
    mountName?: string,
    options?: SubflowMountOptions,
  ): SelectorFnList<TOut, TScope> {
    assertCompilerBranch(this);
    this.cursor.subflowBranch(id, subflow, mountName, options);
    return this;
  }

  /**
   * Adds a way with a whole flow in it that is fetched only when it is picked.
   *
   * @param id - The id that a rule names in `then`.
   * @param resolver - Returns the inner flow, or a promise of it.
   * @param mountName - Its name here, as a person reads it. Without it, that is the `id`.
   * @param options - What goes in and what comes out, as for `addSubFlowChartNext()`.
   */
  addLazySubFlowChartBranch(
    id: string,
    resolver: SubflowResolver,
    mountName?: string,
    options?: SubflowMountOptions,
  ): SelectorFnList<TOut, TScope> {
    this.cursor.lazySubflowBranch(id, resolver, mountName, options);
    return this;
  }

  addBranchList(
    branches: Array<{
      id: string;
      name: string;
      fn?: StageFunction<TOut, TScope>;
    }>,
  ): SelectorFnList<TOut, TScope> {
    for (const { id, name, fn } of branches) {
      this.addFunctionBranch(id, name, fn);
    }
    return this;
  }

  /** Ends the list of ways. What you add next waits for all the picked ones. */
  end(): FlowChartBuilder<TOut, TScope> {
    return this.cursor.finish();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// FlowChartBuilder
// ─────────────────────────────────────────────────────────────────────────────

export class FlowChartBuilder<TOut = any, TScope = any> {
  private _root?: StageNode<TOut, TScope>;
  private _rootSpec?: SerializedPipelineStructure;
  private _cursor?: StageNode<TOut, TScope>;
  private _cursorSpec?: SerializedPipelineStructure;
  private _stageMap = new Map<string, StageFunction<TOut, TScope>>();
  _subflowDefs = new Map<string, { root: StageNode<TOut, TScope> }>();
  private _streamHandlers: StreamHandlers = {};
  /**
   * L7.3 — Build-time observer fan-out. Owned by the builder so every
   * `addX()` method can fire `StructureRecorder` events at the natural
   * moment of the corresponding mutation. Dispatcher is allocated
   * lazily on first attach to keep the zero-recorder path allocation-
   * free.
   */
  private _structureDispatcher?: StructureRecorderDispatcher;
  /**
   * Sealed-after-build flag. Flips to `true` when `.build()` returns a
   * chart. The chart shares this builder's graph and maps by reference, so
   * from then on every door that would change it refuses
   * (`_refuseIfSealed`): through `_needCursor`, the branch lists'
   * `BranchCursor · assertOpen`, and the doors that touch neither.
   * `attachStructureRecorder` and `budget` keep their own messages.
   * `build()` again and the read-only doors keep working.
   */
  private _sealed = false;

  private _logger?: ILogger;
  private _descriptionParts: string[] = [];
  private _stepCounter = 0;
  // NOTE: keyed by stage name (for human-readable descriptions), while stageMap
  // and knownStageIds use id (stable identifier). These are intentionally different
  // namespaces — descriptions are presentational, lookups are structural.
  private _stageDescriptions = new Map<string, string>();
  /** Step number per stage ID — `loopTo` looks the target up by id. */
  private _stageStepMap = new Map<string, number>();
  /** Ids a `loopTo` may target: stages on a path (see `_assertLoopTarget`). */
  private _knownStageIds = new Set<string>();
  /** Fork children (`addListOfFunction`, `addSubFlowChart`, `addLazySubFlowChart`): never loop targets. */
  private _forkChildIds = new Set<string>();
  private _inputSchema?: unknown;
  private _outputSchema?: unknown;
  private _outputMapper?: (finalScope: Record<string, unknown>) => unknown;
  private _scopeFactory?: ScopeFactory<TScope>;

  // ── L7.3 — StructureRecorder attach + dispatch helpers ──────────────────

  /**
   * Plugs in a recorder that hears each step while you build the chart.
   *
   * Attach a `StructureRecorder` for build-phase observation. Multiple
   * recorders coexist (same id allowed; iteration order = attach
   * order). Throws if called after `.build()` — the chart is sealed at
   * that point and any recorder attached late would miss every event
   * fired during construction.
   *
   * **Seed replay**: when this is called AFTER `start()` has already
   * fired (i.e., after the `flowChart()` factory returns), the
   * just-attached recorder receives a one-time `onStageAdded` for the
   * root stage so it observes the seed. Only the new recorder sees
   * the replay; already-attached recorders are not re-fired.
   *
   * **Mid-chain attach caveat**: a recorder attached AFTER one or more
   * `addX()` calls receives the seed replay but MISSES every
   * intermediate event. Attach BEFORE the first `addX()` for complete
   * capture.
   *
   * Public for now to enable direct attach in tests + early consumers.
   * L7.4 will wire `flowChart(..., { structureRecorders: [...] })` as
   * an additional registration site; this method will remain.
   *
   * @param recorder - The recorder.
   */
  attachStructureRecorder(recorder: StructureRecorder): this {
    if (this._sealed) {
      throw new Error(
        `[FlowChartBuilder] attachStructureRecorder('${recorder.id}') called after .build() — chart is sealed; ` +
          'the recorder would miss every structure event from construction. Attach BEFORE .build().',
      );
    }
    stageCompilerFor(this)?.assertOpen();
    if (!this._structureDispatcher) {
      this._structureDispatcher = new StructureRecorderDispatcher();
    }
    this._structureDispatcher.attach(recorder);
    // The seed fires inside `start()` — that runs BEFORE the consumer
    // can post-construct attach. Replay the seed event ONLY into the
    // just-attached recorder so other already-attached recorders don't
    // see a duplicate. Errors are routed through the dispatcher's
    // accumulator so the contract stays uniform.
    if (this._rootSpec) {
      try {
        recorder.onStageAdded?.({
          stageId: this._rootSpec.id,
          name: this._rootSpec.name,
          type: this._rootSpec.type ?? 'stage',
          ...(this._rootSpec.isPausable === true && { isPausable: true }),
          ...(this._rootSpec.tags !== undefined && { tags: [...this._rootSpec.tags] }),
          spec: this._rootSpec as unknown as FlowChartSpec,
        });
      } catch (err) {
        this._structureDispatcher.recordErrorForReplay(recorder.id, 'onStageAdded', err);
      }
    }
    return this;
  }

  /**
   * Inspect accumulated `StructureBuildError`s. Returns empty array
   * when no recorders attached OR no errors occurred. Returns a
   * defensive copy — caller mutations do not affect subsequent calls.
   *
   * **Call on the BUILDER, not the chart returned by `.build()`.**
   * Capture the builder reference before `.build()` if you need
   * post-build access:
   * ```ts
   * const builder = flowChart(...).attachStructureRecorder(rec);
   * const chart = builder.build();
   * const errors = builder.getStructureBuildErrors();
   * ```
   */
  getStructureBuildErrors(): ReturnType<StructureRecorderDispatcher['getErrors']> {
    return this._structureDispatcher?.getErrors() ?? [];
  }

  // Convenience fire helpers — no-op when no dispatcher attached. Keeps
  // every call site a one-liner without the `if (this._structureDispatcher)`
  // boilerplate everywhere.
  private _fireStageAdded(spec: SerializedPipelineStructure): void {
    if (!this._structureDispatcher) return;
    // Read `isPausable` directly from the spec — single source of truth.
    // The previous `extras` argument was a sub-builder footgun: branch
    // helpers in DeciderList/SelectorFnList went through
    // `_fireStageAddedFromSubBuilder` which dropped the extras, silently
    // losing `isPausable: true` on pausable decider/selector branches.
    const isPausable = spec.isPausable === true;
    this._structureDispatcher.fireStageAdded({
      stageId: spec.id,
      name: spec.name,
      type: spec.type ?? 'stage',
      ...(isPausable && { isPausable: true }),
      ...(spec.tags !== undefined && { tags: [...spec.tags] }),
      spec: spec as unknown as FlowChartSpec,
    });
  }

  private _fireStageTagged(spec: SerializedPipelineStructure): void {
    if (!this._structureDispatcher || spec.tags === undefined) return;
    this._structureDispatcher.fireStageTagged({
      stageId: spec.id,
      name: spec.name,
      tags: [...spec.tags],
      spec: spec as unknown as FlowChartSpec,
    });
  }

  private _fireEdgeAdded(from: string, to: string, kind: StructureEdgeKind, label?: string): void {
    if (!this._structureDispatcher) return;
    this._structureDispatcher.fireEdgeAdded({
      from,
      to,
      kind,
      ...(label !== undefined && { label }),
    });
  }

  private _fireLoopEdgeAdded(from: string, to: string): void {
    if (!this._structureDispatcher) return;
    this._structureDispatcher.fireLoopEdgeAdded({ from, to });
  }

  /**
   * Fire the `next` edge(s) from a parent spec to a freshly-added
   * node — with convergence expansion when the parent is a
   * fork / decider / selector with branches.
   *
   * A fork at `parent` is semantically `parent ──fork-branch──► child[i]`
   * for each child, and the chained `.addFunction(X)` continues
   * AFTER the fork converges. The runtime semantics are that each
   * child INDEPENDENTLY feeds `X` (parallel completion → join). The
   * literal "edge from parent to X" would misrepresent this —
   * visualizers and topological algorithms would see one edge where
   * there should be N convergence edges.
   *
   * Fix: when `parentSpec` has branch children (fork or branched
   * decider/selector), fire one `next` edge from EACH child to the
   * target. Otherwise fire the single edge from `parentSpec` itself.
   *
   * Loop-reference children (synthetic spec nodes created by
   * `.loopTo()`) are excluded — they're back-edge markers, not
   * convergence sources. A branch that carries an OWN loop-back `next`
   * (a branch-sourced `loopTo`) is likewise skipped — it loops, it does
   * not converge at the linear next stage.
   *
   * A branch carrying `convergeAt` is REDIRECTED: its single convergence
   * edge fires to its named target instead of `targetId` — expressing an
   * unequal-depth merge (e.g. `tools → call-llm`, bypassing `message-api`).
   * The named target is a forward stage, so it is NOT validated here.
   *
   * Call ORDER constraint: must be called BEFORE the cursor advances
   * to the new target. The caller passes the PRE-ADVANCE parent spec.
   */
  private _fireNextEdgeFromParent(parentSpec: SerializedPipelineStructure, targetId: string, label?: string): void {
    if (!this._structureDispatcher) return;
    const childSpecs = parentSpec.children;
    const isBranchingParent =
      (parentSpec.type === 'fork' || parentSpec.type === 'decider' || parentSpec.type === 'selector') &&
      Array.isArray(childSpecs) &&
      childSpecs.length > 0;
    if (!isBranchingParent) {
      this._fireEdgeAdded(parentSpec.id, targetId, 'next', label);
      return;
    }
    for (const child of childSpecs!) {
      if (child.isLoopReference) continue;
      // A branch with its own loop-back next (branch-sourced loopTo) loops —
      // it does not converge at the linear next stage.
      if (child.next?.isLoopReference) continue;
      if (child.convergeAt) {
        // Redirected convergence: this branch rejoins at its named target.
        this._fireEdgeAdded(child.id, child.convergeAt, 'next');
        continue;
      }
      this._fireEdgeAdded(child.id, targetId, 'next', label);
    }
  }

  private _fireDeciderComplete(
    decider: string,
    type: 'decider' | 'selector',
    branchIds: string[],
    defaultBranch?: string,
  ): void {
    if (!this._structureDispatcher) return;
    this._structureDispatcher.fireDeciderComplete({
      decider,
      type,
      branchIds,
      ...(defaultBranch !== undefined && { defaultBranch }),
    });
  }

  private _fireSubflowMounted(
    subflowId: string,
    subflowName: string,
    rootStageId: string,
    isLazy?: boolean,
    subflowSpec?: SerializedPipelineStructure,
  ): void {
    if (!this._structureDispatcher) return;
    // A mount never replays its subflow's own events, so the path is always the mount's own id.
    this._structureDispatcher.fireSubflowMounted({
      subflowId,
      subflowName,
      rootStageId,
      ...(isLazy === true && { isLazy }),
      ...(subflowSpec !== undefined && { subflowSpec }),
      subflowPath: subflowId,
    });
  }

  /** Sub-builder access (`.b._fireXxx`) is needed by DeciderList /
   *  SelectorFnList; expose the dispatcher through internal helpers
   *  that go through the same no-op-when-absent guard.
   *
   *  @internal — these methods are exposed because TypeScript `private`
   *  doesn't traverse class boundaries. Consumer code MUST NOT call
   *  them; calling them post-construction lets a hostile caller
   *  fabricate structure events and corrupt downstream visualizations
   *  or audit trails. The `_` prefix is intentional convention. */
  _fireEdgeAddedFromSubBuilder(from: string, to: string, kind: StructureEdgeKind, label?: string): void {
    this._fireEdgeAdded(from, to, kind, label);
  }

  /** @internal — see `_fireEdgeAddedFromSubBuilder`. */
  _fireStageAddedFromSubBuilder(spec: SerializedPipelineStructure): void {
    this._fireStageAdded(spec);
  }

  /** @internal — see `_fireEdgeAddedFromSubBuilder`. */
  _fireDeciderCompleteFromSubBuilder(
    decider: string,
    type: 'decider' | 'selector',
    branchIds: string[],
    defaultBranch?: string,
  ): void {
    this._fireDeciderComplete(decider, type, branchIds, defaultBranch);
  }

  /** @internal — see `_fireEdgeAddedFromSubBuilder`. */
  _fireSubflowMountedFromSubBuilder(
    subflowId: string,
    subflowName: string,
    rootStageId: string,
    isLazy?: boolean,
    subflowSpec?: SerializedPipelineStructure,
  ): void {
    this._fireSubflowMounted(subflowId, subflowName, rootStageId, isLazy, subflowSpec);
  }

  /**
   * @internal THE loop-target check, for `loopTo()` and a decider branch's
   * loop (`DeciderList · _applyBranchLoop`). A target is a stage on a path
   * (`_knownStageIds`). A fork child is refused by name: it has no
   * continuation of its own, so a loop back to it runs that child once more
   * and the run ends there. `notFound` is the door's own message.
   */
  _assertLoopTarget(stageId: string, notFound: string): void {
    if (this._forkChildIds.has(stageId)) {
      fail(
        `loopTo('${stageId}'): '${stageId}' is a fork child. A fork child has no continuation of its own, ` +
          "so a loop back to it would run that child once more and end the run. Loop to the fork's own stage instead.",
      );
    }
    if (!this._knownStageIds.has(stageId)) fail(notFound);
  }

  /** @internal — see `_fireEdgeAddedFromSubBuilder`. Used by `DeciderList.loopTo`
   *  to fire a loop back-edge SOURCED FROM A BRANCH node (not the decider). */
  _fireLoopEdgeAddedFromSubBuilder(from: string, to: string): void {
    this._fireLoopEdgeAdded(from, to);
  }

  // ── Description helpers ──

  /** Reserve the step before a sub-builder can add branches. A loop names it by stage id. */
  private _reserveStep(id: string): void {
    this._stepCounter++;
    this._stageStepMap.set(id, this._stepCounter);
  }

  private _appendLazySubflowDescription(id: string, name: string): void {
    this._reserveStep(id);
    this._descriptionParts.push(`${this._stepCounter}. [Lazy Sub-Execution: ${name}]`);
  }

  private _appendDescriptionLine(id: string, name: string, description?: string): void {
    this._reserveStep(id);
    const line = description ? `${this._stepCounter}. ${name} — ${description}` : `${this._stepCounter}. ${name}`;
    this._descriptionParts.push(line);
    if (description) {
      this._stageDescriptions.set(name, description);
    }
  }

  private _appendSubflowDescription(id: string, name: string, subflow: FlowChart<any, any>): void {
    this._reserveStep(id);
    if (subflow.description) {
      const lines = subflow.description.split('\n');
      const stepsIdx = lines.findIndex((l) => l.startsWith('Steps:'));
      if (stepsIdx >= 0) {
        // Builder-composed description (`FlowChart: X\nSteps:\n...`).
        // Inline ONLY the summary above `Steps:` on the mount line, then
        // re-list the step lines once, indented. Embedding the FULL inner
        // description here AND re-listing its steps doubled the text per
        // nesting level — exponential growth, RangeError ("Invalid string
        // length") at ~22 nesting levels of nested build().
        const summary = lines.slice(0, stepsIdx).join(' ').trim();
        this._descriptionParts.push(
          summary
            ? `${this._stepCounter}. [Sub-Execution: ${name}] — ${summary}`
            : `${this._stepCounter}. [Sub-Execution: ${name}]`,
        );
        for (let i = stepsIdx + 1; i < lines.length; i++) {
          if (lines[i].trim()) this._descriptionParts.push(`   ${lines[i]}`);
        }
      } else {
        // Free-form (single-block) description — inline it whole, unchanged.
        this._descriptionParts.push(`${this._stepCounter}. [Sub-Execution: ${name}] — ${subflow.description}`);
      }
    } else {
      this._descriptionParts.push(`${this._stepCounter}. [Sub-Execution: ${name}]`);
    }
  }

  // ── Configuration ──

  setLogger(logger: ILogger): this {
    this._refuseIfSealed('setLogger()');
    this._logger = logger;
    return this;
  }

  /**
   * Says what goes in and what comes out. When a run gets an input, it is checked before the first step.
   *
   * Declare the API contract — input validation, output shape, and output mapper, in one call.
   *
   * If a contract with input schema is declared, chart.run() validates input automatically.
   * Contract data is used by chart.toOpenAPI() and chart.toMCPTool().
   */
  contract(opts: {
    /** The shape of the input, as a Zod schema or as JSON Schema. */
    input?: unknown;
    /** The shape of the answer. It is for the description. */
    output?: unknown;
    /** Makes the answer from the final state. */
    mapper?: (finalScope: Record<string, unknown>) => unknown;
  }): this {
    this._refuseIfSealed('contract()');
    if (opts.input) this._inputSchema = opts.input;
    if (opts.output) this._outputSchema = opts.output;
    if (opts.mapper) this._outputMapper = opts.mapper;
    return this;
  }

  // ── Linear Chaining ──

  start(
    name: string,
    fn: StageFunction<TOut, TScope> | PausableHandler<TScope>,
    id: string,
    description?: string,
    options?: StepDeclarationOptions,
  ): this {
    const operation = `start('${id}')`;
    this._refuseIfSealed(operation);
    admitId('stage id', id, 'stage');
    if (this._root) fail('root already defined; create a new builder');

    // Detect PausableHandler by duck-typing (has .execute property)
    // eslint-disable-next-line no-restricted-syntax
    const isPausable = typeof fn === 'object' && fn !== null && 'execute' in fn;
    const stageFn = isPausable
      ? ((fn as PausableHandler<TScope>).execute as StageFunction<TOut, TScope>)
      : (fn as StageFunction<TOut, TScope>);

    const node: StageNode<TOut, TScope> = { name, id, fn: stageFn };
    if (isPausable) {
      node.isPausable = true;
      node.resumeFn = (fn as PausableHandler<TScope>).resume;
    }
    if (description) node.description = description;
    this._addToMap(id, stageFn);

    const spec: SerializedPipelineStructure = { name, id, type: 'stage' };
    if (isPausable) spec.isPausable = true;
    if (description) spec.description = description;
    applyStageDeclarations(node, spec, options, operation, 'step');

    this._installRoot(node, spec, id);

    this._appendDescriptionLine(id, name, description);
    return this;
  }

  /**
   * Start a chart whose ROOT stage IS a selector — it runs first (reading
   * args, seeding state, returning the chosen branch ids via `select()`),
   * and its branches attach directly to the root. Mirrors `start()` for the
   * root-node setup, then returns a `SelectorFnList` bound to the root so
   * `.addFunctionBranch()` / `.addSubFlowChartBranch()` / `.end()` work
   * exactly as they do after `addSelectorFunction()`.
   *
   * Use when the first thing a chart does is choose among branches — e.g. a
   * `Context` selector that inits + picks which context slots to engineer,
   * with no separate seed stage before it.
   */
  startSelector(
    name: string,
    fn: StageFunction<any, TScope>,
    id: string,
    description?: string,
    options?: StageDeclarationOptions & { failFast?: boolean },
  ): SelectorFnList<TOut, TScope> {
    const operation = `startSelector('${id}')`;
    this._refuseIfSealed(operation);
    admitId('stage id', id, 'stage');
    if (this._root) fail('root already defined; create a new builder');

    const node: StageNode<TOut, TScope> = { name, id, fn: fn as StageFunction<TOut, TScope> };
    if (description) node.description = description;
    // See `addSelectorFunction` for what `failFast` does to a multi-branch selection.
    if (options?.failFast) node.failFast = true;
    this._addToMap(id, fn as StageFunction<TOut, TScope>);

    const spec: SerializedPipelineStructure = { name, id, type: 'stage', hasSelector: true };
    if (description) spec.description = description;
    applyStageDeclarations(node, spec, options, operation, 'selector');

    this._installRoot(node, spec, id);

    this._reserveStep(id);

    return new SelectorFnList<TOut, TScope>(
      this,
      node,
      spec,
      this._descriptionParts,
      this._stageDescriptions,
      this._stepCounter,
      description,
    );
  }

  /**
   * Adds the next step.
   *
   * @param name - The name of the step, as a person reads it.
   * @param fn - What the step does: a function that gets the scope.
   * @param id - The short name of the step in the record. Each step of a chart has its own.
   * @param description - What the step is for, in a sentence.
   */
  addFunction(name: string, fn: StageFunction<TOut, TScope>, id: string, description?: string): this {
    admitId('stage id', id, 'stage');
    const cur = this._needContinuationCursor(`addFunction('${id}')`);
    const curSpec = this._needCursorSpec();

    const node: StageNode<TOut, TScope> = { name, id, fn };
    if (description) node.description = description;
    this._addToMap(id, fn);

    const spec: SerializedPipelineStructure = { name, id, type: 'stage' };
    if (description) spec.description = description;

    this._appendNext(cur, curSpec, node, spec, id);

    this._appendDescriptionLine(id, name, description);
    return this;
  }

  /**
   * Makes the retry a part of the chart: each try, check, decision and wait is a step of its own.
   *
   * Compose a keyed outside operation, reconciliation, shared retry decision and wait as ordinary chart nodes.
   *
   * @param id - The name of the loop. The ids of its steps begin with it.
   */
  addRetryLoop<TValue = unknown>(id: string, options: RetryLoopOptions<TScope, TValue>): this {
    this._needCursor();
    for (const stageId of [id, `${id}-reconcile`, `${id}-decide`, `${id}-retry`, `${id}-done`, `${id}-stop`]) {
      admitId('retry loop stage id', stageId, 'stage');
      if (this._idTaken(stageId)) fail(`retry loop stage id '${stageId}' already exists`);
    }
    appendRetryLoop(this, id, options, (budget, branch) => {
      const cursor = this._needCursor();
      const node = branch === undefined ? cursor : cursor.children?.find((child) => child.id === branch);
      const spec =
        branch === undefined
          ? this._needCursorSpec()
          : this._needCursorSpec().children?.find((child) => child.id === branch);
      if (node === undefined || spec === undefined) fail('retry loop budget node missing');
      declareRetryLoopBudget(node!, budget);
      if (budget.timeoutMs !== undefined) spec!.timeoutMs = budget.timeoutMs;
    });
    return this;
  }

  /**
   * Adds a step that hands over words while it is still at work.
   *
   * @param name - The name of the step, as a person reads it.
   * @param fn - What the step does. Its third argument is a function that sends one word.
   * @param id - The short name of the step in the record. Each step of a chart has its own.
   * @param streamId - The name of the stream. Without it, that is the name of the step.
   * @param description - What the step is for, in a sentence.
   */
  addStreamingFunction(
    name: string,
    fn: StageFunction<TOut, TScope>,
    id: string,
    streamId?: string,
    description?: string,
  ): this {
    admitId('stage id', id, 'stage');
    const cur = this._needContinuationCursor(`addStreamingFunction('${id}')`);
    const curSpec = this._needCursorSpec();

    const node: StageNode<TOut, TScope> = {
      name,
      id,
      fn,
      isStreaming: true,
      streamId: streamId ?? name,
    };
    if (description) node.description = description;
    this._addToMap(id, fn);

    const spec: SerializedPipelineStructure = {
      name,
      id,
      type: 'streaming',
      isStreaming: true,
      streamId: streamId ?? name,
    };
    if (description) spec.description = description;

    this._appendNext(cur, curSpec, node, spec, id);

    this._appendDescriptionLine(id, name, description);
    return this;
  }

  /**
   * Adds a step that can stop the run and wait for an answer.
   *
   * Add a pausable stage — can pause execution and resume later with input.
   *
   * The handler has two phases:
   * - `execute`: runs first time. Return any non-void value to pause (it becomes
   *   the checkpoint's `pauseData`); return void/undefined to continue normally.
   * - `resume`: runs when the flowchart is resumed with input.
   *
   * @param name - The name of the step, as a person reads it.
   * @param id - The short name of the step in the record. Each step of a chart has its own.
   * @param description - What the step is for, in a sentence.
   * @example
   * ```typescript
   * .addPausableFunction('ApproveOrder', {
   *   execute: async (scope) => {
   *     scope.orderId = '123';
   *     return { question: 'Approve?' };
   *   },
   *   resume: async (scope, input) => {
   *     scope.approved = input.approved;
   *   },
   * }, 'approve-order', 'Manager approval gate')
   * ```
   */
  addPausableFunction(name: string, handler: PausableHandler<TScope>, id: string, description?: string): this {
    admitId('stage id', id, 'stage');
    const cur = this._needContinuationCursor(`addPausableFunction('${id}')`);
    const curSpec = this._needCursorSpec();

    const node: StageNode<TOut, TScope> = {
      name,
      id,
      fn: handler.execute as StageFunction<TOut, TScope>,
      isPausable: true,
      resumeFn: handler.resume,
    };
    if (description) node.description = description;
    this._addToMap(id, handler.execute as StageFunction<TOut, TScope>);

    const spec: SerializedPipelineStructure = {
      name,
      id,
      type: 'stage',
      isPausable: true,
    };
    if (description) spec.description = description;

    this._appendNext(cur, curSpec, node, spec, id);

    this._appendDescriptionLine(id, name, description);
    return this;
  }

  // ── Detach (builder-native composition) ──
  //
  // Sugar over `addFunction` that generates a stage which calls
  // `scope.$detachAndForget(...)` or `scope.$detachAndJoinLater(...)`
  // at runtime. ZERO engine changes — pure composition over the
  // existing scope-method primitives.
  //
  // For `addDetachAndJoinLater`, the returned handle is stored in
  // shared state via `$setValue` (which bypasses the typed-proxy
  // unwrap that would otherwise strip the handle's class methods).
  // Downstream stages read it via `scope[options.handleKey]` or
  // `scope.$getValue(options.handleKey)` — both preserve methods
  // because the value was stored raw.

  /**
   * Starts another flow and does not wait for it.
   *
   * Add a stage that fires a child flowchart on the given driver and
   * DISCARDS the handle. Pure fire-and-forget — useful for telemetry
   * exports, audit log shipping, cache warm-up.
   *
   * @param id - The id of this step in the chart.
   * @param child - The flow to start.
   * @param options.driver The driver to schedule on (e.g. `microtaskBatchDriver`).
   * @param options.inputMapper Maps the parent's scope to the child's input.
   *   Defaults to passing `undefined`.
   * @param options.mountName Display name; defaults to `id`.
   * @param options.description Stage description for narrative + tools.
   *
   * @example
   * ```ts
   * import { microtaskBatchDriver } from 'footprintjs/detach';
   *
   * flowChart('process', processFn, 'process')
   *   .addDetachAndForget('telemetry', telemetryChart, {
   *     driver: microtaskBatchDriver,
   *     inputMapper: (scope) => ({ event: 'processed', orderId: scope.orderId }),
   *   })
   *   .addFunction('next', nextFn, 'next')
   *   .build();
   * ```
   */
  addDetachAndForget(
    id: string,
    child: import('./types.js').FlowChart<any, any>,
    options: {
      /** Decides when the other flow starts, such as `microtaskBatchDriver`. */
      driver: import('../detach/types.js').DetachDriver;
      /** What the other flow gets from this one. */
      inputMapper?: (scope: TScope) => unknown;
      /** Its name, as a person reads it. Without it, that is the `id`. */
      mountName?: string;
      /** What the step is for, in a sentence. */
      description?: string;
    },
  ): this {
    refuseDetachCapture(options);
    const name = options.mountName ?? id;
    return this.addFunction(
      name,
      ((scope: any) => {
        refuseDetachCapture(options);
        const input = options.inputMapper ? options.inputMapper(scope as TScope) : undefined;
        scope.$detachAndForget(options.driver, child, input);
      }) as StageFunction<TOut, TScope>,
      id,
      options.description,
    );
  }

  /**
   * Starts another flow, and gives you a handle, so that you can wait for it later.
   *
   * Add a stage that fires a child flowchart on the given driver and
   * delivers the resulting `DetachHandle` to a consumer-supplied
   * `onHandle` callback. The handle CANNOT be stored in shared state
   * — `StageContext.setValue` calls `structuredClone` which drops
   * class prototypes (and therefore the handle's `.wait()` method).
   *
   * The callback pattern is the explicit alternative: keep handles in
   * a closure-local array (or whatever shape suits) and have a
   * downstream stage `await Promise.all(...)` over them.
   *
   * @param id - The id of this step in the chart.
   * @param child - The flow to start.
   * @example
   * ```ts
   * import { microtaskBatchDriver } from 'footprintjs/detach';
   * import type { DetachHandle } from 'footprintjs/detach';
   *
   * const handles: DetachHandle[] = [];
   *
   * const chart = flowChart('seed', seedFn, 'seed')
   *   .addDetachAndJoinLater('eval-a', evalChart, {
   *     driver: microtaskBatchDriver,
   *     inputMapper: (scope) => scope.configA,
   *     onHandle: (h) => handles.push(h),
   *   })
   *   .addDetachAndJoinLater('eval-b', evalChart, {
   *     driver: microtaskBatchDriver,
   *     inputMapper: (scope) => scope.configB,
   *     onHandle: (h) => handles.push(h),
   *   })
   *   .addFunction('join', async (scope) => {
   *     const settled = await Promise.all(handles.map((h) => h.wait()));
   *     scope.results = settled;
   *   }, 'join')
   *   .build();
   * ```
   *
   * Note: putting `handles` in a module-level closure is fine for
   * single-run scripts. For server code that runs the same chart
   * concurrently across requests, allocate a new closure per run
   * (e.g., wrap chart construction in a factory function) so handles
   * from different runs don't bleed into each other.
   */
  addDetachAndJoinLater(
    id: string,
    child: import('./types.js').FlowChart<any, any>,
    options: {
      /** Decides when the other flow starts, such as `microtaskBatchDriver`. */
      driver: import('../detach/types.js').DetachDriver;
      /** Gets the handle. Its `wait()` gives you the result. */
      onHandle: (handle: import('../detach/types.js').DetachHandle) => void;
      /** What the other flow gets from this one. */
      inputMapper?: (scope: TScope) => unknown;
      /** Its name, as a person reads it. Without it, that is the `id`. */
      mountName?: string;
      /** What the step is for, in a sentence. */
      description?: string;
    },
  ): this {
    refuseDetachCapture(options);
    const name = options.mountName ?? id;
    return this.addFunction(
      name,
      ((scope: any) => {
        refuseDetachCapture(options);
        const input = options.inputMapper ? options.inputMapper(scope as TScope) : undefined;
        const handle = scope.$detachAndJoinLater(options.driver, child, input);
        options.onHandle(handle);
      }) as StageFunction<TOut, TScope>,
      id,
      options.description,
    );
  }

  // ── Branching ──

  /**
   * Adds a step that picks one way.
   *
   * @param name - The name of the step, as a person reads it.
   * @param fn - Returns the id of the branch to take, or what `decide()` gives.
   * @param id - The short name of the step in the record. Each step of a chart has its own.
   * @param description - What the step is for, in a sentence.
   * @param options - More about this step, such as `retry` or `tags`.
   */
  addDeciderFunction(
    name: string,
    fn: StageFunction<any, TScope>,
    id: string,
    description?: string,
    /** `{ retry }` gives the DECIDER STAGE a retry policy. Declared here rather
     *  than via `.retry()` because this method returns a `DeciderList`, where a
     *  chained modifier could mean the decider OR the branch just added;
     *  `{ tags }` likewise. */
    options?: StageDeclarationOptions,
  ): DeciderList<TOut, TScope> {
    admitId('stage id', id, 'stage');
    const operation = `addDeciderFunction('${id}')`;
    const cur = this._needContinuationCursor(operation);
    const curSpec = this._needCursorSpec();

    // No dispatcher guard on `cur`: after `.end()` the cursor IS the closed
    // decider/selector, and this decider is a NEW node at its `next` (a chain
    // of dispatchers). Re-opening the SAME dispatcher is `BranchCursor · assertOpen`'s refusal.
    const node: StageNode<TOut, TScope> = { name, id, fn };
    if (description) node.description = description;
    this._addToMap(id, fn);

    const spec: SerializedPipelineStructure = { name, id, type: 'stage', hasDecider: true };
    if (description) spec.description = description;
    applyStageDeclarations(node, spec, options, operation, 'decider');

    this._appendNext(cur, curSpec, node, spec, id);

    this._reserveStep(id);

    return new DeciderList<TOut, TScope>(
      this,
      node,
      spec,
      this._descriptionParts,
      this._stageDescriptions,
      this._stepCounter,
      description,
    );
  }

  /**
   * Adds a step that picks one way or several. The picked ways run at the same time.
   *
   * @param name - The name of the step, as a person reads it.
   * @param fn - Returns the ids of the branches to take, or what `select()` gives.
   * @param id - The short name of the step in the record. Each step of a chart has its own.
   * @param description - What the step is for, in a sentence.
   * @param options - More about this step, such as `retry` or `tags`.
   */
  addSelectorFunction(
    name: string,
    fn: StageFunction<any, TScope>,
    id: string,
    description?: string,
    /** `{ retry }` gives the SELECTOR STAGE a retry policy — same reasoning as
     *  `addDeciderFunction`: this method returns a sub-builder, so a chained
     *  `.retry()` would be ambiguous; `{ tags }` likewise. */
    options?: StageDeclarationOptions & {
      /** With `true`, the first error ends the run. Without it, the other branches still finish, and the run goes on. */
      failFast?: boolean;
    },
  ): SelectorFnList<TOut, TScope> {
    admitId('stage id', id, 'stage');
    const operation = `addSelectorFunction('${id}')`;
    const cur = this._needContinuationCursor(operation);
    const curSpec = this._needCursorSpec();

    // No dispatcher guard on `cur` — see `addDeciderFunction`.
    const node: StageNode<TOut, TScope> = { name, id, fn };
    if (description) node.description = description;
    // `failFast`: when the selector picks ≥2 branches they fan out in parallel
    // via ChildrenExecutor. Default = best effort (every branch runs to
    // completion even if some fail). `failFast: true` = the first branch to fail
    // stops the others and rejects the run — use when ALL selected branches
    // are REQUIRED (e.g. assembling a request from independent-but-required parts),
    // not best-effort fan-out. Same flag `addListOfFunction` exposes.
    if (options?.failFast) node.failFast = true;
    this._addToMap(id, fn);

    const spec: SerializedPipelineStructure = { name, id, type: 'stage', hasSelector: true };
    if (description) spec.description = description;
    applyStageDeclarations(node, spec, options, operation, 'selector');

    this._appendNext(cur, curSpec, node, spec, id);

    this._reserveStep(id);

    return new SelectorFnList<TOut, TScope>(
      this,
      node,
      spec,
      this._descriptionParts,
      this._stageDescriptions,
      this._stepCounter,
      description,
    );
  }

  // ── Parallel (Fork) ──

  /**
   * Adds steps that run at the same time. The next step waits for all of them.
   *
   * @param children - The steps to run together.
   */
  addListOfFunction(
    children: SimplifiedParallelSpec<TOut, TScope>[],
    options?: {
      /** With `true`, the first error ends the run. Without it, the others still finish, and the run goes on. */
      failFast?: boolean;
    },
  ): this {
    const { cur, curSpec } = this._needForkParent('addListOfFunction()');
    const forkId = cur.id;

    curSpec.type = 'fork';
    if (options?.failFast) cur.failFast = true;

    for (const child of children) {
      const { id, name, fn } = child;
      if (!id) fail(`child id required under '${cur.name}'`);
      admitId('fork child id', id, 'stage');
      if (cur.children?.some((c) => c.id === id)) {
        fail(`duplicate child id '${id}' under '${cur.name}'`);
      }

      const node: StageNode<TOut, TScope> = { name: name ?? id, id };
      if (fn) {
        node.fn = fn;
      }
      this._registerStage(id, fn);

      const spec: SerializedPipelineStructure = {
        name: name ?? id,
        id,
        type: 'stage',
        isParallelChild: true,
        parallelGroupId: forkId,
      };
      applyStageDeclarations(node, spec, child, `addListOfFunction child '${id}'`, 'parallel function');

      this._appendForkChild(cur, curSpec, node, spec, id);
      this._fireEdgeAdded(curSpec.id, spec.id, 'fork-branch');
    }

    const childNames = children.map((c) => c.name || c.id).join(', ');
    this._stepCounter++;
    this._descriptionParts.push(`${this._stepCounter}. Runs in parallel: ${childNames}`);

    this._cursorTail = `the parallel children (${childNames})`;
    return this;
  }

  /**
   * Runs one branch for each item, side by side. How many there are is known only when it runs.
   *
   * Run ONE BRANCH PER ITEM, in parallel — with the number of branches decided
   * at RUN time from the payload rather than at build time.
   *
   * `addListOfFunction` fans out a fixed set of branches you name in the chart.
   * This fans out over data the chart has not seen yet: three chunks make three
   * branches, ten make ten. Each branch runs as its own isolated subflow — its
   * own memory, its own commit log, addressable in every trace query at
   * `<stageId>~<index>` — so branches cannot corrupt each other's in-flight
   * state, and a backward slice through a branch result works with no special
   * handling. Design: docs/design/execution-control.md.
   *
   * @param name - The name of the step, as a person reads it.
   * @param id - The short name of the step in the record. Each step of a chart has its own.
   *
   *   May not contain `~` (reserved — the branch segments are built from this id).
   * @param config `{ items, branch, maxBranches, into, failFast?, concurrency? }`:
   *   - `items(scope)` picks what to fan out over (reads are tracked);
   *   - `branch(item, index)` builds the chart for ONE item (each branch's
   *     scope is also seeded with `item` and `index`, so the input is in the
   *     trace rather than hidden in a closure);
   *   - `maxBranches` is REQUIRED — an unbounded fan-out driven by model output
   *     is a resource attack, so there is no default to forget. Extra items do
   *     not run and the truncation is recorded;
   *   - `into` is REQUIRED — the state key the ordered results array is written
   *     to. `into[i]` is branch `i`'s result, in ITEMS order, whatever order
   *     the branches finished in;
   *   - `failFast` is the same policy the rest of the library's parallelism
   *     uses: with `true` the first failing branch stops the others and rejects
   *     the run, omitted runs them all
   *     best-effort (a failed branch's slot is `undefined`);
   *   - `concurrency` is how many branches run at once. Omitted = all of them. The next
   *     branch starts when one has ended, and `into` keeps ITEMS order.
   * @param description - What the step is for, in a sentence.
   *
   * @example
   * ```ts
   * flowChart<State>('Split', splitFn, 'split')
   *   .addParallelForEach('Review each chunk', 'review-chunks', {
   *     items: (scope) => scope.chunks,
   *     branch: (chunk, i) => buildReviewChart(chunk, i),
   *     maxBranches: 8,
   *     into: 'reviews',
   *   })
   *   .addFunction('Merge', mergeFn, 'merge')   // reads scope.reviews
   *   .build();
   * ```
   */
  addParallelForEach<TItem = any>(
    name: string,
    id: string,
    config: ParallelForEachConfig<TItem, TScope>,
    description?: string,
  ): this {
    const operation = `addParallelForEach('${id}')`;
    const cur = this._needContinuationCursor(operation);
    const curSpec = this._needCursorSpec();

    // The generated branch segments embed this id verbatim
    // (`<id>~<index>`), so a marker inside it would make the segment
    // ambiguous to parse. Refusing it here — on a brand-new method, at zero
    // back-compat cost — kills the ambiguity class outright and keeps
    // `parseBranchSegment` a split at the last marker instead of a heuristic.
    admitId('parallelForEach stage id', id, 'segment');
    this._claimFreshId(id, operation);
    if (!config || typeof config.items !== 'function' || typeof config.branch !== 'function') {
      fail(`${operation} requires items(scope) and branch(item, index) functions.`);
    }
    // REQUIRED, both of them — see docs/design/execution-control.md (D2).
    if (typeof config.maxBranches !== 'number' || !Number.isInteger(config.maxBranches) || config.maxBranches < 1) {
      fail(
        `${operation} requires maxBranches — a positive integer ceiling on how many ` +
          'branches one execution may start. There is deliberately no default: an unbounded fan-out ' +
          'driven by runtime data (model output, an upstream API) is a resource attack. Pick the ' +
          'largest number this flow can afford. See docs/design/execution-control.md.',
      );
    }
    if (typeof config.into !== 'string' || config.into === '') {
      fail(
        `${operation} requires into — the state key its ordered results array is ` +
          'written to. There is deliberately no default derived from the stage id: a derived key ' +
          'could silently overwrite state the chart already owns. See docs/design/execution-control.md.',
      );
    }
    const limitProblem = config.concurrency === undefined ? undefined : inTurnProblem(config.concurrency);
    if (limitProblem !== undefined) fail(`${operation}: ${limitProblem}`);

    const node: StageNode<TOut, TScope> = {
      name,
      id,
      isDynamicParallel: true,
      parallelForEach: config as ParallelForEachConfig<any, TScope>,
    };
    if (description) node.description = description;
    if (config.failFast !== undefined) node.failFast = config.failFast;

    // `type: 'fork'` — a fan-out is what this is, and every existing consumer
    // already knows how to draw one. The "branches are decided at runtime"
    // detail rides `isDynamicParallel` rather than a new node type, so nothing
    // downstream has to learn a new word to keep working.
    const spec: SerializedPipelineStructure = { name, id, type: 'fork', isDynamicParallel: true };
    if (description) spec.description = description;

    this._appendNext(cur, curSpec, node, spec, id);

    this._appendDescriptionLine(id, name, description ?? `Runs one branch per item into '${config.into}'`);
    return this;
  }

  // ── Subflow Mounting ──

  /**
   * Puts a whole flow beside others, so that they run at the same time.
   *
   * @param id - The id of the inner flow in this chart.
   * @param subflow - The inner flow, already built.
   * @param mountName - Its name here, as a person reads it. Without it, that is the `id`.
   * @param options - What goes in and what comes out, as for `addSubFlowChartNext()`.
   */
  addSubFlowChart(id: string, subflow: FlowChart<any, any>, mountName?: string, options?: SubflowMountOptions): this {
    stageCompilerFor(this);
    const operation = `addSubFlowChart('${id}')`;
    const { cur, curSpec } = this._needForkParent(operation);

    if (cur.children?.some((c) => c.id === id)) {
      fail(`duplicate child id '${id}' under '${cur.name}'`);
    }
    assertSubflowIdAllowed(id);

    const subflowName = mountName || id;
    const forkId = cur.id;
    this._mountSubflow(id, operation, subflow, () => {
      const node = subflowMountNode<TOut, TScope>(id, subflowName, options);

      const spec = subflowMountSpec(id, subflowName, {
        isParallelChild: true,
        parallelGroupId: forkId,
        subflowStructure: subflow.buildTimeStructure,
      });

      // The mount's ONLY tag site: the cursor stays on the parent (see
      // `_cursorTail`), so `.tag()` after this call refuses.
      applyMountDeclarations(node, spec, options, operation);

      curSpec.type = 'fork';
      this._appendForkChild(cur, curSpec, node, spec, id);
      this._fireEdgeAdded(curSpec.id, id, 'fork-branch');
      this._fireSubflowMounted(id, subflowName, id, false, subflow.buildTimeStructure);
    });
    this._appendSubflowDescription(id, subflowName, subflow);

    this._cursorTail = `the subflow mount '${subflowName}'`;
    return this;
  }

  /**
   * Puts a whole flow beside others, and fetches it only when the run gets there.
   *
   * @param id - The id of the inner flow in this chart.
   * @param resolver - Returns the inner flow, or a promise of it.
   * @param mountName - Its name here, as a person reads it. Without it, that is the `id`.
   * @param options - What goes in and what comes out, as for `addSubFlowChartNext()`.
   */
  addLazySubFlowChart(id: string, resolver: SubflowResolver, mountName?: string, options?: SubflowMountOptions): this {
    const operation = `addLazySubFlowChart('${id}')`;
    const { cur, curSpec } = this._needForkParent(operation);

    if (cur.children?.some((c) => c.id === id)) {
      fail(`duplicate child id '${id}' under '${cur.name}'`);
    }
    assertSubflowIdAllowed(id);
    this._claimFreshId(id, operation);

    const subflowName = mountName || id;
    const forkId = cur.id;

    const node = subflowMountNode<TOut, TScope>(id, subflowName, options, false, { subflowResolver: resolver });

    // Lazy mount stub. The lazy subflow's internals will be shaped at
    // resolution time.
    const spec = subflowMountSpec(id, subflowName, {
      isParallelChild: true,
      parallelGroupId: forkId,
      isLazy: true,
    });

    applyMountDeclarations(node, spec, options, operation);

    curSpec.type = 'fork';
    this._appendForkChild(cur, curSpec, node, spec, id);
    this._fireEdgeAdded(curSpec.id, id, 'fork-branch');
    this._fireSubflowMounted(id, subflowName, id, true);

    this._appendLazySubflowDescription(id, subflowName);

    this._cursorTail = `the lazy subflow mount '${subflowName}'`;
    return this;
  }

  /**
   * Adds an inner flow that is fetched only when the run gets there.
   *
   * @param id - The id of the inner flow in this chart.
   * @param resolver - Returns the inner flow, or a promise of it.
   * @param mountName - Its name here, as a person reads it. Without it, that is the `id`.
   * @param options - What goes in and what comes out, as for `addSubFlowChartNext()`.
   */
  addLazySubFlowChartNext(
    id: string,
    resolver: SubflowResolver,
    mountName?: string,
    options?: SubflowMountOptions,
  ): this {
    const operation = `addLazySubFlowChartNext('${id}')`;
    const cur = this._needContinuationCursor(operation);
    const curSpec = this._needCursorSpec();

    if (cur.next) {
      fail(`cannot add subflow as next when next is already defined at '${cur.name}'`);
    }
    assertSubflowIdAllowed(id);
    this._claimFreshId(id, operation);

    const subflowName = mountName || id;

    const node = subflowMountNode<TOut, TScope>(id, subflowName, options, false, { subflowResolver: resolver });

    // Lazy mount stub. The lazy subflow's internals will be shaped at
    // resolution time.
    const spec = subflowMountSpec(id, subflowName, { isLazy: true });

    applyMountDeclarations(node, spec, options, operation);

    this._appendNext(cur, curSpec, node, spec, id);
    this._fireSubflowMounted(id, subflowName, id, true);

    this._appendLazySubflowDescription(id, subflowName);

    return this;
  }

  /**
   * Puts a whole flow into this one, as the next step.
   *
   * @param id - The id of the inner flow in this chart.
   * @param subflow - The inner flow, already built.
   * @param mountName - Its name here, as a person reads it. Without it, that is the `id`.
   */
  addSubFlowChartNext(
    id: string,
    subflow: FlowChart<any, any>,
    mountName?: string,
    options?: SubflowMountOptions,
  ): this {
    stageCompilerFor(this);
    const operation = `addSubFlowChartNext('${id}')`;
    const cur = this._needContinuationCursor(operation);
    const curSpec = this._needCursorSpec();

    if (cur.next) {
      fail(`cannot add subflow as next when next is already defined at '${cur.name}'`);
    }
    assertSubflowIdAllowed(id);

    const subflowName = mountName || id;
    this._mountSubflow(id, operation, subflow, () => {
      const node = subflowMountNode<TOut, TScope>(id, subflowName, options);
      const attachedSpec = subflowMountSpec(id, subflowName, { subflowStructure: subflow.buildTimeStructure });
      nativeMountPort.declare?.(this, node, cur);

      // A linear mount moves the cursor, so `.tag()` after it also works —
      // `applyTags` refuses a second declaration if both sites are used.
      applyMountDeclarations(node, attachedSpec, options, operation);

      this._appendNext(cur, curSpec, node, attachedSpec, id);
      this._fireSubflowMounted(id, subflowName, id, false, subflow.buildTimeStructure);
    });
    this._appendSubflowDescription(id, subflowName, subflow);

    return this;
  }

  // ── Retry ──

  /**
   * Tries the step you just added again when it fails.
   *
   * Give the stage you JUST added a declarative retry policy.
   *
   * ## Why declare it instead of writing a loop inside the stage
   *
   * A retry hand-rolled inside a stage function is invisible to the trace. The
   * narrative shows one stage, the commit log shows one entry, and the two
   * failed calls that came before the successful one left no mark anywhere —
   * an unexplained behaviour in a library whose whole point is that nothing
   * invisible happens. Declared here, every attempt is part of the record: each
   * attempt fires `FlowRecorder.onAttempt` with its `AttemptRecord` (outcome,
   * duration, failure category, the retry-or-stop decision), which is what
   * feeds the narrative — one line per attempt, in order, between the
   * attempts' own reads and writes. The stage's execution-tree node keeps the
   * records (`attempts`, `attemptSummary`). A failed attempt that is retried
   * also fires `FlowRecorder.onStageRetry`, which the narrative does not tell
   * twice.
   *
   * ## What an attempt is
   *
   * A failed attempt's staged writes are DISCARDED — the next attempt starts
   * from committed state, never from the wreckage of the last try. The final
   * attempt behaves exactly as a stage with no policy does: on success it
   * commits; on failure it commits what it wrote and rethrows (footprint has
   * never had rollback, and retry does not introduce one).
   *
   * A pause is not a failure: neither `addPausableFunction`'s pause nor
   * `interrupt()` is ever retried. Nor is a cancelled run.
   *
   * @example
   * ```ts
   * flowChart<State>('Fetch user', fetchFn, 'fetch-user')
   *   .addFunction('Charge card', chargeFn, 'charge')
   *   .retry({ attempts: 3, backoffMs: (n) => 100 * 2 ** (n - 1) })
   *   .addFunction('Confirm', confirmFn, 'confirm')
   * ```
   *
   * Applies to the CURRENT cursor — the stage added by the immediately
   * preceding `start()` / `addFunction()` / `addStreamingFunction()` /
   * `addPausableFunction()`. Where the cursor would be ambiguous (a decider,
   * selector, branch, or fork child), declare the policy in that method's own
   * `retry` option instead.
   */
  retry(policy: RetryPolicy): this {
    const cur = this._needCursor();
    const curSpec = this._needCursorSpec();

    // A subflow mount / parallel fork hangs CHILDREN off the current stage and
    // leaves the cursor on that stage. Attaching the policy to the cursor here
    // would silently retry the stage BEFORE the thing you just wrote.
    if (this._cursorTail) {
      fail(
        `retry() cannot follow ${this._cursorTail} — that attaches to '${cur.name}' without moving the cursor, so ` +
          `the policy would land on '${cur.name}' rather than on what you just added. Declare the policy at its own ` +
          'site instead: on the stages INSIDE a subflow chart, or via the `retry` field on an addListOfFunction child.',
      );
    }
    if (cur.retry) fail(`retry already defined at '${cur.name}'`);
    if (cur.isSubflowRoot) {
      fail(
        `retry() cannot be applied to the subflow mount '${cur.name}' — a mount has no stage function of its own. ` +
          'Declare the policy on the stages INSIDE the subflow chart instead.',
      );
    }
    if (cur.isDynamicParallel) {
      fail(
        `retry() cannot be applied to the parallel-for-each stage '${cur.name}' — it has no stage function of its ` +
          'own. Declare the policy on the stages inside the branch chart its `branch` factory returns.',
      );
    }
    if (cur.isLoopRef) fail(`retry() cannot be applied to the loop reference '${cur.name}'`);

    applyRetryPolicy(cur, curSpec, policy, `retry() at '${cur.name}'`);
    return this;
  }

  // ── Side effects ──

  /**
   * Says that the step you just added changes something outside, such as a charge or a mail.
   *
   * Declare that the stage you JUST added changes an outside system — a charge, an email, a write to another
   * service (10.1, design §3.3) — and give the rule for its idempotency key.
   *
   * ## Why declare it
   *
   * A retry is safe for a read. For a charge it is safe only when the outside system can tell a retry from a new
   * request — by an idempotency key. So the builder refuses a touching stage that may retry (`.retry({ attempts >
   * 1 })`, in either order) without a key rule: a double charge must be impossible to write by accident. A default
   * key made by the library was rejected — the run id changes across a resume and a caller's whole-run retry, the
   * two places a double charge actually happens. The key must name the OPERATION: derive it from the input the rule
   * is handed, never from model output (`({ getState }) => …` reads it from state). A
   * keyless touching stage may not `interrupt()`: a resume re-runs it from its top. In a chart that pauses, derive
   * keys from state (`({ getState }) => …`): the run's input does not cross a resume.
   *
   * ## What it changes at run time
   *
   * The stage always runs on the attempt runner. The key rule runs ONCE per execution, before attempt 1, and every
   * attempt gets the key as `scope.$attempt().idempotencyKey` — pass it to the system. Every attempt record says
   * what it did there (`effect`: `'applied'`, `'none'` when the error itself declares `effect: 'none'`, else
   * `'unknown'`). When ANY attempt left the effect unknown — it timed out, was cut, or failed without the adapter
   * saying nothing was sent — the stage fails with `UnknownEffectError`: reconcile with the system by the key, do
   * not retry blindly. The spec carries the system's name (`touches`).
   *
   * @param system - The name of the outside system, such as `'stripe'`.
   * @example
   * ```ts
   * flowChart<Order>('Load order', loadFn, 'load')
   *   .addFunction('Charge card', chargeFn, 'charge')
   *   .touches('stripe', { idempotencyKey: ({ args }) => `order-${(args as { orderId: string }).orderId}` })
   *   .retry({ attempts: 3, timeoutMs: 20_000 })
   * ```
   *
   * Applies to the CURRENT cursor, like `.retry()`; where the cursor would be ambiguous (a decider, selector,
   * branch, or fork child), declare it in that method's own `touches` option. Refused: on a subflow mount, a
   * parallel-for-each stage or a loop reference (no function of their own), after a mount or a fork (the cursor did
   * not move), twice, with a system that is not a name, and with a key that is not a function.
   */
  touches(
    system: string,
    options?: {
      /** Makes the key that each try sends along, so that the other side can tell a repeat. */
      readonly idempotencyKey?: StageTouches['idempotencyKey'];
    },
  ): this {
    const cur = this._needCursor();
    const curSpec = this._needCursorSpec();
    if (this._cursorTail) {
      fail(
        `touches() cannot follow ${this._cursorTail} — that attaches to '${cur.name}' without moving the cursor. ` +
          'Declare it at its own site: on the stages INSIDE a subflow chart, or via the `touches` field on an ' +
          'addListOfFunction child.',
      );
    }
    if (cur.isSubflowRoot) {
      fail(`touches() cannot be applied to the subflow mount '${cur.name}' — declare it on the stages INSIDE it.`);
    }
    if (cur.isDynamicParallel) {
      fail(
        `touches() cannot be applied to the parallel-for-each stage '${cur.name}' — declare it on the stages of ` +
          'the branch chart.',
      );
    }
    if (cur.isLoopRef) fail(`touches() cannot be applied to the loop reference '${cur.name}'`);
    applyTouches(
      cur,
      curSpec,
      { system, ...(options?.idempotencyKey !== undefined && { idempotencyKey: options.idempotencyKey }) },
      `touches() at '${cur.name}'`,
    );
    return this;
  }

  // ── Failure ──

  /**
   * Keeps an error of the step you just added in the state, and goes on.
   *
   * Keep the error of the step you JUST added in state and go on, instead of failing the run.
   *
   * The next step runs and finds the error under `into`, as a {@link CaughtError}. To take another path, let that
   * step be a decider that reads the key:
   *
   * ```ts
   * .addFunction('Charge card', chargeFn, 'charge')
   * .catchError({ into: 'chargeError' })
   * .addDeciderFunction('Charged?', (scope) => (scope.chargeError ? 'refuse' : 'ship'), 'charged')
   * ```
   *
   * WHY state and not a second kind of edge: the error is then on the record like any other value, so a decision that
   * reads it can be walked back to the step that failed, and a stored recording holds it.
   *
   * `retry` comes first: the error is kept when no attempt is left. What the step wrote before it failed lands, as it
   * always does. A later pass of the step that does not fail takes its error away again. Steps may share a key: it holds
   * the last error that was kept, and `caughtBy` names the step that kept it. Under a redaction rule the key holds the
   * real text in state, and the record hides what the rule hides.
   *
   * On a mount it keeps any failure of the sub-flow and of its mappers; on `addParallelForEach`, a failure of the
   * fan-out (with `failFast`, of a branch).
   *
   * Never kept: a pause or a question, and a run that was cancelled or is out of time. A step cannot keep the failure
   * when what it wrote itself cannot be stored. A mount keeps such a failure of its mappers and of the steps inside it.
   *
   * Applies to the CURRENT cursor, like `.retry()`. A branch, a fork-child mount and the first step of a chart have
   * the same rule as an option. Refused on a decider, a selector and a function that is a branch of a fan-out.
   */
  catchError(rule: CatchErrorConfig): this {
    const cur = this._needCursor();
    if (this._cursorTail) {
      fail(
        `catchError() cannot follow ${this._cursorTail} — that attaches to '${cur.name}' without moving the cursor, ` +
          `so the rule would land on '${cur.name}'. Declare it in the options of the mount: { catchError: { into } }. A function in a list cannot have it.`,
      );
    }
    if (cur.isLoopRef) fail(`catchError() cannot be applied to the loop reference '${cur.name}'`);
    // An option may be left out. A call without a rule is a mistake, so it is checked like any other rule.
    const given = rule ?? ({} as CatchErrorConfig);
    applyCatchError(cur, this._needCursorSpec(), given, `catchError() at '${cur.name}'`, catchErrorSite(cur));
    return this;
  }

  // ── Declared tags ──

  /**
   * Puts names on the step you just added, so that you can find it in the record.
   *
   * Put NAMES on the stage you JUST added. The first commit bundle of each
   * execution of that stage carries them (`CommitBundle.tags` — the bundle
   * `commitStops` keys on), and the built spec advertises them
   * (`SerializedPipelineStructure.tags`).
   *
   * ## Why declare it instead of deriving it from ids
   *
   * A reader that wants "the LLM turns" of a stored recording had to classify
   * stages from their ids — a switch over `runtimeStageId` that parses `#` and
   * `/`, lives in the consumer, and silently goes stale when a stage is
   * renamed. Declared here, the name travels WITH the commit: a recording from
   * any chart carries its own milestones, and `tagStops` (foottrace)
   * scrubs them with no id conventions at all.
   *
   * ## What a tag is, and is not
   *
   * A tag is a NAME declared at build time — never a value. There is no
   * run-time `$tag()`: a runtime string could carry data (`'user:' + email`)
   * past every redaction point. Data-dependent marks are a keep rule over
   * the fold at read time, or telemetry via `$emit`. Free strings: footprintjs
   * owns no vocabulary; a consumer declares its own (`'milestone:<kind>'`).
   *
   * Stamped ONCE per execution of the stage: retry attempts share one stamp,
   * a failed stage keeps its tag (the error path commits before it rethrows),
   * a stage that `interrupt()`s and is resumed is two tagged stops on a chain
   * because it ran twice, and an EMPTY commit is a tagged stop too. A subflow
   * mount or a parallel-for-each stage can be tagged; the tag lands on the
   * bundle that records its result — for a mount, its FIRST bundle in the
   * parent log (the exit bundle carries none), while the subflow's own log
   * is untouched: its inner stages declare their own.
   *
   * @param names - One or more names, such as `'payment'`.
   * @example
   * ```ts
   * flowChart<State>('Seed', seedFn, 'seed')
   *   .addFunction('Call model', callFn, 'call-llm')
   *   .tag('milestone:llm-turn')
   *   .addFunction('Route', routeFn, 'route')
   *   .tag('milestone:decision', 'audit')
   * ```
   *
   * Applies to the CURRENT cursor — the stage added by the immediately
   * preceding `start()` / `addFunction()` / `addStreamingFunction()` /
   * `addPausableFunction()` / `addSubFlowChartNext()` / `addParallelForEach()`.
   * Where the cursor would be ambiguous (a decider, selector, branch, or fork
   * child), declare the tags in that method's own `tags` option instead. A
   * subflow MOUNT has that option too (`SubflowMountOptions.tags`, 9.21.1)
   * — and for a fork-child mount (`addSubFlowChart`) or a branch mount
   * (`addSubFlowChartBranch`) it is the ONLY site: those leave the cursor on
   * the parent, so `.tag()` after them refuses rather than mis-attribute.
   *
   * Refused at build time: an empty name, a non-string, the reserved
   * branch-segment marker `~` inside a name, a name declared twice, and a
   * second declaration on the same stage.
   */
  tag(...names: readonly string[]): this {
    const cur = this._needCursor();
    const curSpec = this._needCursorSpec();

    // Same mis-attribution guard as `.retry()`: after a mount or a fork the
    // cursor still points at the stage BEFORE what you just wrote.
    if (this._cursorTail) {
      fail(
        `tag() cannot follow ${this._cursorTail} — that attaches to '${cur.name}' without moving the cursor, so ` +
          `the names would land on '${cur.name}' rather than on what you just added. Declare the tags at their own ` +
          "site instead: via the `tags` field in the mount's own options (`SubflowMountOptions.tags`, 9.21.1), or " +
          'via the `tags` field on an addListOfFunction child. The stages INSIDE a subflow chart declare their own.',
      );
    }
    if (cur.isLoopRef) fail(`tag() cannot be applied to the loop reference '${cur.name}'`);
    if (names.length === 0) fail(`tag() at '${cur.name}': at least one name is required`);

    applyTags(cur, curSpec, names, `tag() at '${cur.name}'`);
    // The stage's `onStageAdded` has already fired (the door comes after
    // the add), so the names go out as their own event — a recorder that
    // copied fields at add time would otherwise never see them (9.24.0).
    this._fireStageTagged(curSpec);
    return this;
  }

  /**
   * Declare public names for inputs this stage consumes that its record cannot replay,
   * such as `'clock'` or `'file'`. Use code-owned labels and keep values, secrets,
   * and customer identifiers out of them. Read the declaration from the built spec.
   *
   * Where the cursor stays on the parent, put `outsideInputs` in the branch, fork
   * child or mount's options. Declare all names once per stage.
   */
  outside(...names: readonly string[]): this {
    const cur = this._needCursor();
    const curSpec = this._needCursorSpec();
    if (this._cursorTail) {
      fail(
        `outside() cannot follow ${this._cursorTail} — the cursor still points at '${cur.name}'. ` +
          'Put the names in the affected stage’s outsideInputs option.',
      );
    }
    if (cur.isLoopRef) fail(`outside() cannot be applied to the loop reference '${cur.name}'`);
    if (names.length === 0) fail(`outside() at '${cur.name}': at least one name is required`);
    applyOutsideInputs(cur, curSpec, names, `outside() at '${cur.name}'`);
    return this;
  }

  // ── Time budget ──

  /**
   * Says how long a run may take. `build()` refuses a chart whose own limits add up to more.
   *
   * Declare the chart's time budget: the most milliseconds a caller gives one run (design §3.2).
   *
   * WHY: the incident behind it — a stage retried an SDK call four times, 40 s each, past a caller's 120 s, and the
   * record said "one stage, one error". Both numbers were declared: the policy on the stage, the budget of the
   * caller. So `build()` checks one against the other: it REFUSES the chart when its declared policies already allow
   * longer (`attempts × timeoutMs` plus the waits, summed along the slowest path — see `timeBudget`), and in dev mode
   * names every stage it cannot bound (no `timeoutMs`, a function backoff with no `maxBackoffMs`, a loop, a lazy
   * subflow, a `parallelForEach`). The spec root carries it (`budgetMs`); at run start, a deadline shorter than it is
   * a dev-mode warning.
   *
   * Chart-level, so it may be declared anywhere before `build()`, once.
   *
   * @param ms - The time in milliseconds.
   * @example
   * ```ts
   * flowChart<State>('Read', readFn, 'read', { retry: { attempts: 1, timeoutMs: 5_000 } })
   *   .addFunction('Charge', chargeFn, 'charge')
   *   .retry({ attempts: 4, timeoutMs: 40_000, backoffMs: 1_000 })
   *   .budget(120_000)
   *   .build(); // throws: its declared policies allow 168000 ms, over its budget by 48000 ms
   * ```
   */
  budget(ms: number): this {
    if (this._sealed) fail('budget() after build() — declare the budget before building the chart');
    stageCompilerFor(this)?.assertOpen();
    const rootSpec = this._rootSpec ?? fail('budget() before start() — start the chart first');
    // At most Number.MAX_SAFE_INTEGER: the worst case saturates there, so a larger budget could never be exceeded.
    if (!(typeof ms === 'number' && ms > 0 && ms <= Number.MAX_SAFE_INTEGER)) {
      fail(
        'budget(ms) must be a finite number of milliseconds > 0, at most Number.MAX_SAFE_INTEGER ' +
          `(got ${typeof ms === 'number' ? ms : typeof ms})`,
      );
    }
    if (rootSpec.budgetMs !== undefined) fail(`budget already declared (${rootSpec.budgetMs} ms) — declare it once`);
    rootSpec.budgetMs = ms;
    return this;
  }

  // ── Loop ──

  /**
   * Goes back to an earlier step.
   *
   * Make a loop back to `stageId` the current stage's continuation. The loop
   * ends this path: a door that would attach a stage after it is refused
   * (`_needContinuationCursor`), so add every stage before `loopTo()`.
   *
   * @param stageId - The id of the step to go back to.
   */
  loopTo(stageId: string): this {
    const cur = this._needCursor();
    const curSpec = this._needCursorSpec();

    if (curSpec.loopTarget) fail(`loopTo already defined at '${cur.name}'`);
    if (cur.next) fail(`cannot set loopTo when next is already defined at '${cur.name}'`);

    this._assertLoopTarget(stageId, `loopTo('${stageId}') target not found — did you pass a stage name instead of id?`);

    cur.next = { name: stageId, id: stageId, isLoopRef: true };
    curSpec.loopTarget = stageId;
    curSpec.next = { name: stageId, id: stageId, type: 'loop', isLoopReference: true };

    const targetStep = this._stageStepMap.get(stageId);
    if (targetStep !== undefined) {
      this._descriptionParts.push(`→ loops back to step ${targetStep}`);
    } else {
      this._descriptionParts.push(`→ loops back to ${stageId}`);
    }

    // L7.3 — Fire the loop back-edge event. Distinct from `onEdgeAdded`
    // because runtime `onLoop` carries `iteration: number` which has no
    // build meaning — separate event keeps payloads honest.
    this._fireLoopEdgeAdded(cur.id, stageId);
    return this;
  }

  // ── Streaming ──

  onStream(handler: StreamTokenHandler): this {
    this._refuseIfSealed('onStream()');
    this._streamHandlers.onToken = handler;
    return this;
  }

  onStreamStart(handler: StreamLifecycleHandler): this {
    this._refuseIfSealed('onStreamStart()');
    this._streamHandlers.onStart = handler;
    return this;
  }

  onStreamEnd(handler: StreamLifecycleHandler): this {
    this._refuseIfSealed('onStreamEnd()');
    this._streamHandlers.onEnd = handler;
    return this;
  }

  // ── Output ──

  /** Finishes the chart. What you get can run, draw itself and describe itself. */
  build(): RunnableFlowChart<TOut, TScope> {
    const compiler = stageCompilerFor(this);
    if (compiler) return compiler.build((prepare) => FlowChartBuilder.prototype._buildChart.call(this, prepare));
    return this._buildChart();
  }

  private _buildChart(prepare?: (chart: FlowChart<TOut, TScope>) => void): RunnableFlowChart<TOut, TScope> {
    const root = this._root ?? fail('empty tree; call start() first');
    const rootSpec = this._rootSpec ?? fail('empty spec; call start() first');

    const subflows: Record<string, { root: StageNode<TOut, TScope> }> = {};
    for (const [key, def] of this._subflowDefs) {
      subflows[key] = def;
    }

    const rootName = root.name;
    const description =
      this._descriptionParts.length > 0 ? `FlowChart: ${rootName}\nSteps:\n${this._descriptionParts.join('\n')}` : '';

    const chart: FlowChart<TOut, TScope> = {
      root,
      stageMap: this._stageMap,
      buildTimeStructure: rootSpec,
      ...(Object.keys(subflows).length > 0 ? { subflows } : {}),
      ...(this._logger ? { logger: this._logger } : {}),
      description,
      stageDescriptions: new Map(this._stageDescriptions),
      ...(this._inputSchema ? { inputSchema: this._inputSchema } : {}),
      ...(this._outputSchema ? { outputSchema: this._outputSchema } : {}),
      ...(this._outputMapper ? { outputMapper: this._outputMapper } : {}),
      // Auto-embed TypedScope factory if none was explicitly set.
      // This means ANY way of creating a FlowChartBuilder (flowChart(), new FlowChartBuilder(),
      // or any subclass) automatically gets TypedScope — no manual setScopeFactory needed.
      scopeFactory: this._scopeFactory ?? (createTypedScopeFactory() as unknown as ScopeFactory<TScope>),
    };

    if (rootSpec.budgetMs !== undefined) this._checkBudget(chart);
    prepare?.(chart);
    // Seal once a chart exists: it shares the graph, so later doors refuse (`_refuseIfSealed`).
    const runnable = makeRunnable(chart);
    nativeMountPort.finalize?.(this, chart);
    this._sealed = true;
    return runnable;
  }

  /**
   * The declared budget, checked (owner ruling Q2): refused when the chart's bounded part alone allows longer — a
   * time its declared policies allow a run to take, so the budget cannot be promised; every stage it cannot bound is
   * a dev-mode warning.
   */
  private _checkBudget(chart: FlowChart<TOut, TScope>): void {
    const report = timeBudget(chart);
    const refusal = budgetRefusal(report);
    if (refusal !== undefined) fail(refusal);
    if (!isDevMode()) return;
    const warning = budgetWarning(report, chart.root.name);
    // eslint-disable-next-line no-console
    if (warning !== undefined) console.warn(warning);
  }

  /** Override the scope factory. Rarely needed — auto-embeds TypedScope by default. */
  setScopeFactory(factory: ScopeFactory<TScope>): this {
    this._refuseIfSealed('setScopeFactory()');
    this._scopeFactory = factory;
    return this;
  }

  /** Gives you the shape of the chart as plain data. */
  toSpec<TResult = SerializedPipelineStructure>(): TResult {
    const rootSpec = this._rootSpec ?? fail('empty tree; call start() first');
    return rootSpec as TResult;
  }

  /** The graph so far as Mermaid text — the same walker as the built chart's `toMermaid()` (`chartToMermaid`). */
  toMermaid(): string {
    return chartToMermaid(this._root ?? fail('empty tree; call start() first'));
  }

  // ── Internals (exposed for helper classes) ──

  /** A seed announces its stage (including any pausable flag), with no incoming edge. */
  private _installRoot(node: StageNode<TOut, TScope>, spec: SerializedPipelineStructure, id: string): void {
    this._root = node;
    this._rootSpec = spec;
    this._cursor = node;
    this._advanceCursorSpec(spec);
    this._knownStageIds.add(id);
    this._fireStageAdded(spec);
  }

  /**
   * Link both graphs before announcing the new stage, then emit its incoming
   * edges. Retain the parent spec across the cursor change: a fork, decider or
   * selector can converge from several children. Linear mounts, including lazy
   * ones, are loop targets just like functions. A dispatcher's branches and
   * completion are announced separately by its sub-builder.
   */
  private _appendNext(
    parent: StageNode<TOut, TScope>,
    parentSpec: SerializedPipelineStructure,
    node: StageNode<TOut, TScope>,
    spec: SerializedPipelineStructure,
    id: string,
  ): void {
    parent.next = node;
    parentSpec.next = spec;
    this._cursor = node;
    this._advanceCursorSpec(spec);
    this._knownStageIds.add(id);
    this._fireStageAdded(spec);
    this._fireNextEdgeFromParent(parentSpec, id);
  }

  /**
   * A parallel child leaves both cursors on the fork. The caller announces
   * the fork edge next, then the mount event for a subflow. The parent never
   * replays a mounted chart's own structure events.
   */
  private _appendForkChild(
    parent: StageNode<TOut, TScope>,
    parentSpec: SerializedPipelineStructure,
    node: StageNode<TOut, TScope>,
    spec: SerializedPipelineStructure,
    id: string,
  ): void {
    parent.children = parent.children || [];
    parent.children.push(node);
    parentSpec.children = parentSpec.children || [];
    parentSpec.children.push(spec);
    this._forkChildIds.add(id);
    this._fireStageAdded(spec);
  }

  private _needCursor(): StageNode<TOut, TScope> {
    this._refuseIfSealed();
    return this._cursor ?? fail('cursor undefined; call start() first');
  }

  /**
   * The cursor a door attaches a continuation (`next`) to. After `.loopTo()`
   * the cursor's `next` IS its continuation — the loop edge — and a stage
   * attached there would silently replace it. Every door that writes the
   * cursor's `next` asks here; fork children, modifiers, `end()` and
   * `build()` do not, so they are unchanged.
   */
  private _needContinuationCursor(door: string): StageNode<TOut, TScope> {
    const cur = this._needCursor();
    if (cur.next?.isLoopRef) {
      fail(
        `${door} after loopTo('${cur.next.id}') at '${cur.name}': the loop is this path's continuation, ` +
          'so nothing can follow it. Add the stage before loopTo().',
      );
    }
    return cur;
  }

  /**
   * @internal The one sealed check. `build()` hands out a chart that shares
   * this builder's graph by reference, so a change after it would edit a chart
   * that may already be running.
   */
  _refuseIfSealed(door?: string): void {
    if (!this._sealed) {
      stageCompilerFor(this)?.assertOpen();
      return;
    }
    const chartId = this._rootSpec?.id ?? '';
    fail(
      `${door ? `${door}: ` : ''}builder sealed by build() — chart '${chartId}' is already built and shares this ` +
        "builder's graph, so it cannot change. Declare every stage before build(), or start a new builder for another chart.",
    );
  }

  private _needCursorSpec(): SerializedPipelineStructure {
    return this._cursorSpec ?? fail('cursor undefined; call start() first');
  }

  /**
   * The node a fan-out (`addListOfFunction`, `addSubFlowChart`,
   * `addLazySubFlowChart`) hangs its children on — the cursor, unless the
   * cursor's `children` already MEAN something else:
   *
   * - a subflow MOUNT — the engine reads a mount that carries children as the
   *   mounted chart's OWN content (`NodeResolver · resolveSubflowReference`),
   *   so a fork hung there ran INSIDE the subflow: the subflow's real chart
   *   never ran, everything after the fork ran twice, and a pause after it was
   *   checkpointed under the wrong subflow path (and refused on resume);
   * - a DECIDER or a SELECTOR (the cursor after `.end()`) — its children are
   *   its branches, so a fork child became a branch nobody picks;
   * - a `parallelForEach` — its branches come from `items` at run time and
   *   built children are never dispatched, so the fork never ran.
   *
   * Through 9.37.0 the builder hung the fork there anyway. So after such a
   * node the fork continues AFTER it: a function-less fork node
   * `<nodeId>-fork` becomes the node's `next` and the new cursor — the shape
   * `addFunction(...).addListOfFunction(...)` already builds, which every
   * reader (engine, resume, structure, spec) handles. A second fan-out call
   * reuses that node, as it would any cursor. The id is reserved both ways:
   * refused here when a stage already has it, and by stage admission /
   * `_registerSubflowDef` when a later stage or mount asks for it.
   */
  private _needForkParent(door: string): { cur: StageNode<TOut, TScope>; curSpec: SerializedPipelineStructure } {
    const owner = this._needCursor();
    const ownerSpec = this._needCursorSpec();
    const childrenMeanSomethingElse =
      owner.isSubflowRoot || owner.isDynamicParallel || owner.deciderFn || owner.selectorFn;
    if (!childrenMeanSomethingElse) return { cur: owner, curSpec: ownerSpec };
    // The fork node becomes the owner's `next` — a continuation of its path.
    this._needContinuationCursor(door);

    const id = `${owner.id}-fork`;
    if (this._idTaken(id)) {
      fail(
        `cannot fan out after '${owner.name}': the fork node it needs, '${id}', ` +
          `is already a stage id. Add a stage after '${owner.name}' and fan out from it.`,
      );
    }
    const node: StageNode<TOut, TScope> = { name: id, id };
    const spec: SerializedPipelineStructure = { name: id, id, type: 'fork' };
    owner.next = node;
    ownerSpec.next = spec;
    this._cursor = node;
    this._advanceCursorSpec(spec);
    this._knownStageIds.add(id);
    this._forkNodeIds.add(id);
    this._fireStageAdded(spec);
    this._fireNextEdgeFromParent(ownerSpec, id);
    return { cur: node, curSpec: spec };
  }

  /** Ids `_needForkParent` generated — no later stage or mount may take one. */
  private _forkNodeIds = new Set<string>();

  /** Shared by stage admission and subflow registration: reserved structural ids cannot be reused. */
  private _refuseForkNodeId(id: string): void {
    if (this._claimedIds.has(id)) {
      fail(`id '${id}' is already used by a subflow mount or a parallelForEach in this chart. Rename the stage.`);
    }
    if (!this._forkNodeIds.has(id)) return;
    fail(
      `id '${id}' is taken: it is the fork node the builder placed after '${id.slice(0, -'-fork'.length)}' ` +
        '(a fan-out right after a subflow mount, decider, selector or parallelForEach continues on it). ' +
        'Rename the stage.',
    );
  }

  /**
   * Ids the subflow-mount and parallelForEach doors claimed (`_claimFreshId`). Every stage door
   * consults it (`_refuseForkNodeId`), so a later stage cannot take a mount's id, in either order.
   */
  private _claimedIds = new Set<string>();

  /** Structural declarations without an embedded function; not function entries or loop targets. */
  private _functionlessStageIds = new Set<string>();

  /** True when an earlier stage, branch, fork child, mount or generated fork node holds `id`. */
  private _idTaken(id: string): boolean {
    return (
      this._knownStageIds.has(id) ||
      this._stageMap.has(id) ||
      this._functionlessStageIds.has(id) ||
      this._subflowDefs.has(id) ||
      this._claimedIds.has(id) ||
      this._forkNodeIds.has(id)
    );
  }

  /**
   * @internal The subflow-mount doors (eager and lazy) and `addParallelForEach`
   * claim their id here: refused when taken, recorded when fresh. Through
   * 9.37.0 the lazy doors and `addParallelForEach` registered their id in no
   * map, and until this release an eager mount was checked only one way, so a
   * later stage could take its id. Loop-ref stubs reference an existing stage
   * rather than claiming a new id. Reusable function stages retain their
   * separate `_addToMap` rule.
   */
  _claimFreshId(id: string, door: string): void {
    if (this._idTaken(id)) {
      fail(`${door}: id '${id}' is already used by another stage or mount in this chart. Give it its own id.`);
    }
    this._claimedIds.add(id);
  }

  /**
   * What was attached to the CURSOR without advancing it — a subflow mount, a
   * parallel fork's children. Cleared by {@link _advanceCursorSpec}, the single
   * choke point every cursor-advancing method already goes through, so this
   * marker cannot drift as new builder methods are added.
   *
   * Read by `.retry()`, `.touches()` and `.tag()`. Those mounts hang children
   * off the current stage and leave the cursor pointing at that stage, so a
   * chained modifier would silently attach to the stage BEFORE the thing you
   * just wrote — exactly the silent mis-attribution this codebase refuses
   * elsewhere (see the branch-segment marker rules). Naming what was last
   * added lets the refusal say something useful.
   */
  private _cursorTail?: string;

  /**
   * Advance the spec cursor. Retained as a method so call sites stay
   * one-liners and future cursor-related side effects have a hook.
   */
  private _advanceCursorSpec(newSpec: SerializedPipelineStructure | undefined): void {
    this._cursorTail = undefined;
    this._cursorSpec = newSpec;
  }

  _stageMapHas(key: string): boolean {
    return this._stageMap.has(key);
  }

  /**
   * @internal Register a mounted subflow's definition — first mount wins,
   * at every eager mount site (linear, fork child, decider and selector
   * branch). A SECOND mount under the same id is allowed (existing charts do
   * it) and shares the first one's definition — but a pause inside either
   * cannot be resumed: a checkpoint's `subflowPath` names the subflow id, not
   * the mount, so `resume()` refuses the ambiguous path. Dev mode says so
   * here, at build time, where the id can still be changed.
   */
  _registerSubflowDef(id: string, root: StageNode<TOut, TScope>): void {
    if (!this._subflowDefs.has(id)) {
      this._subflowDefs.set(id, { root });
      return;
    }
    if (isDevMode()) {
      // eslint-disable-next-line no-console
      console.warn(
        `[footprint] subflow id '${id}' is mounted more than once in this chart. The mounts share one ` +
          'definition, and a pause inside either cannot be resumed — the checkpoint cannot say which mount ' +
          'paused. Give each mount its own id.',
      );
    }
  }

  /**
   * @internal One admission path for optional-function children and branches.
   * A missing function does not erase the graph identity: check reservations
   * and record it for future fresh-id claims, without adding a function or a
   * loop target. Existing function references by id/name remain legal.
   */
  _registerStage(id: string, fn: StageFunction<TOut, TScope> | undefined): void {
    if (fn) {
      this._addToMap(id, fn);
      return;
    }
    this._refuseForkNodeId(id);
    this._functionlessStageIds.add(id);
  }

  _addToMap(id: string, fn: StageFunction<TOut, TScope>) {
    this._refuseForkNodeId(id);
    if (this._stageMap.has(id)) {
      const existing = this._stageMap.get(id);
      if (existing !== fn) fail(`stageMap collision for id '${id}'`);
    }
    this._stageMap.set(id, fn);
  }

  _mergeStageMap(other: Iterable<readonly [string, StageFunction<TOut, TScope>]>, prefix?: string) {
    mergeEagerStageMap(this._stageMap, other, prefix);
  }

  /**
   * Prefix a node tree with a subflow path segment at MOUNT time — the one
   * prefixer, `engine/graph/prefixNodeTree.ts` (the traverser calls the same
   * function at RUN time). Kept as the builder's door for its mount sites.
   */
  _prefixNodeTree(node: StageNode<TOut, TScope>, prefix: string): StageNode<TOut, TScope> {
    return prefixNodeTree(node, prefix);
  }

  /** @internal The shared native entry for all eager mount forms. */
  _mountSubflow(
    id: string,
    door: string,
    subflow: FlowChart<any, any>,
    place: () => StageNode<TOut, TScope> | void,
  ): void {
    mountEagerSubflow(this, stageCompilerFor(this), this._stageMap, id, subflow, place, () => {
      // The generated fork node's own message first; then the claim every stage door consults.
      if (this._forkNodeIds.has(id)) this._refuseForkNodeId(id);
      this._claimFreshId(id, door);
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Factory Function
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Starts a flow with its first step.
 *
 * Start a flowchart with its first stage; returns a fluent builder.
 *
 * Chain `.addFunction()` / `.addDeciderFunction()` / `.addSelectorFunction()` /
 * `.addSubFlowChart()` etc. to add more stages, then finish with `.build()`.
 *
 * @param name - The name of the first step, as a person reads it.
 * @param fn - What the step does: a function that gets the scope. Or a `PausableHandler`, for a step that asks a person.
 * @param id - The short name of the step in the record. Each step of a chart has its own. Traces, the commit log
 *   and `runtimeStageId` use it.
 * @param options - More about the first step, such as `description` or `retry`. Optional `{ description?,
 *   structureRecorders?, retry?, touches?, catchError?, tags?, outsideInputs?, failFast? }` (`FlowChartOptions`).
 *   `retry`, `touches`, `catchError`, `tags`, and `outsideInputs` apply to this first stage; `failFast` is read only
 *   by `flowChartSelector` and is ignored here.
 *
 * @example
 * const chart = flowChart<State>('FetchUser', async (scope) => {
 *   scope.user = await getUser();
 * }, 'fetch-user')
 *   .addFunction('Process', processFn, 'process')
 *   .build();
 *
 * const trace = narrative();
 * const result = await chart.recorder(trace).run();
 * console.log(trace.getEntries().map((e) => e.text).join('\n'));
 */
// Overload 1: typed state with options object.
export function flowChart<TState extends object>(
  name: string,
  fn: TypedStageFunction<TState> | PausableHandler<TypedScope<TState>>,
  id: string,
  options?: FlowChartOptions,
): FlowChartBuilder<any, TypedScope<TState>>;

// Overload 2: explicit generics with options object.
export function flowChart<TOut = any, TScope = any>(
  name: string,
  fn: StageFunction<TOut, TScope> | PausableHandler<TScope>,
  id: string,
  options?: FlowChartOptions,
): FlowChartBuilder<TOut, TScope>;

// Single implementation — accepts the options bag (or undefined).
export function flowChart<TOut = any, TScope = any>(
  name: string,
  fn: StageFunction<TOut, TScope> | PausableHandler<TScope>,
  id: string,
  options?: FlowChartOptions,
): FlowChartBuilder<TOut, TScope> {
  return startFlowChart(new FlowChartBuilder<TOut, TScope>(), name, fn, id, options);
}

/**
 * Starts a flow whose first step picks one way or several.
 *
 * Like `flowChart()`, but the ROOT stage is a SELECTOR — it runs first and
 * its branches attach directly to it (no separate seed stage). Returns a
 * `SelectorFnList`; declare branches then call `.end()` to get the builder
 * back for any subsequent stages.
 *
 * @param name - The name of the first step, as a person reads it.
 * @param fn - Returns the ids of the branches to take, or what `select()` gives.
 * @param id - The short name of the step in the record. Each step of a chart has its own.
 * @param options - More about the first step, such as `description` or `failFast`.
 * @example
 *   flowChartSelector<MyState>('Context', contextSelectorFn, 'context')
 *     .addSubFlowChartBranch('sf-system-prompt', sysSlot, 'System Prompt', {...})
 *     .addSubFlowChartBranch('sf-messages', msgSlot, 'Messages', {...})
 *     .end()
 *     .addFunction('messageAPI', assembleFn, 'message-api')
 *     .build();
 */
export function flowChartSelector<TOut = any, TScope = any>(
  name: string,
  fn: StageFunction<any, TScope>,
  id: string,
  options?: FlowChartOptions,
): SelectorFnList<TOut, TScope> {
  const builder = new FlowChartBuilder<TOut, TScope>();
  if (options?.structureRecorders) {
    for (const rec of options.structureRecorders) {
      builder.attachStructureRecorder(rec);
    }
  }
  return builder.startSelector(name, fn, id, options?.description, {
    ...(options?.failFast !== undefined && { failFast: options.failFast }),
    ...(options?.retry && { retry: options.retry }),
    ...(options?.touches && { touches: options.touches }),
    ...(options?.catchError !== undefined && { catchError: options.catchError }),
    ...(options?.tags && { tags: options.tags }),
    outsideInputs: options?.outsideInputs,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Spec to StageNode Converter
// ─────────────────────────────────────────────────────────────────────────────

/** Inflate the structural graph. Executable stage metadata comes from the builder. */
export function specToStageNode(spec: FlowChartSpec): StageNode<any, any> {
  const inflate = (s: FlowChartSpec): StageNode<any, any> => ({
    name: s.name,
    id: s.id,
    children: s.children?.length ? s.children.map(inflate) : undefined,
    next: s.next ? inflate(s.next) : undefined,
  });
  return inflate(spec);
}
