/**
 * FlowchartTraverser — Pre-order DFS traversal of StageNode graph.
 *
 * Unified traversal algorithm for all node shapes. `executeNode` is a
 * TRAMPOLINE driver: it runs `executeNodeStep` (one node) in
 * a flat loop, following tail continuations (linear `next`, loop edges,
 * dynamic next, flat decider dispatch) iteratively — so chain length and
 * loop iterations never grow the call stack. Only true tree nesting (fork
 * children, with-continuation decider/selector branches, subflow mounts)
 * recurses.
 *
 * `executeNodeStep` stamps the visit's identity, then runs the one step for the node's kind:
 *   mountStep     a sub-flow: load it if it is lazy, run it (SubflowExecutor), go on after it
 *   perItemStep   `addParallelForEach`: branches made from the payload (ParallelForEachHandler)
 *   selectorStep  some of the branches, side by side (SelectorHandler)
 *   deciderStep   exactly one branch (DeciderHandler)
 *   stageStep     everything else: the function, the node it may return, the children, the next step
 *
 * Break semantics: If a stage calls breakFn(), commit and STOP.
 * Commit model: a stage's writes are staged and committed by
 * `commitStage` / `commitStageWrites` after it returns or throws.
 */

import { buildRuntimeStageId } from 'foottrace';

import { isDeadlineReason, readDeadline } from '../../attempt/deadline.js';
import type { EffectTarget } from '../../attempt/effect.js';
import { admitIdempotencyKey, isCarriedTouches, touchesProblem } from '../../attempt/effect.js';
import { readDeclaredOutsideInputs } from '../../attempt/outsideInputNames.js';
import { attemptCeiling, attemptTimeoutMs, retryPolicyProblem } from '../../attempt/policy.js';
import { freezeDeep } from '../../attempt/record.js';
import { runAttempts } from '../../attempt/runner.js';
import type { RetryPolicy, RunCorrelation, StageTouches } from '../../attempt/types.js';
import { catchErrorOf, catchErrorProblem, catchErrorSite } from '../../errors/caughtError.js';
import { extractErrorInfo, thrownText } from '../../errors/errorInfo.js';
import { refuseReservedId } from '../../ids/reservedIds.js';
import { nativeMountPort, unavailableMountSettlement } from '../../memory/nativeMountPort.js';
import type { StageContext } from '../../memory/StageContext.js';
import { setDeclaredOutsideInputs } from '../../memory/stageOutsideInputs.js';
import { storedControlFor } from '../../memory/storedControlLifecycle.js';
import { isPauseSignal } from '../../pause/types.js';
import { snapshotRunInput } from '../../scope/protection/readonlyInput.js';
import type { ScopeProtectionMode } from '../../scope/protection/types.js';
import { prefixNodeTree } from '../graph/prefixNodeTree.js';
import { copyStageNode, isStageNodeReturn } from '../graph/StageNode.js';
import { GuardedLogger } from '../guardedLogger.js';
import { endsTheRun, reportBranchFailure } from '../handlers/branchFailure.js';
import { type ResumedBranchTables, savedTable } from '../handlers/branchTables.js';
import { createBreakHandler, startBreakState } from '../handlers/breakFlag.js';
import { ChildrenExecutor } from '../handlers/ChildrenExecutor.js';
import { commitStage } from '../handlers/commitStage.js';
import { ContinuationResolver, logDispatchError } from '../handlers/ContinuationResolver.js';
import { DeciderHandler } from '../handlers/DeciderHandler.js';
import { endThrownStage, failStage } from '../handlers/failStage.js';
import { inTurnProblem } from '../handlers/inTurn.js';
import { dropKeptError } from '../handlers/keptError.js';
import { lazyChart } from '../handlers/lazyChart.js';
import { writeWhereParentDoes } from '../handlers/mountAddress.js';
import { NodeResolver } from '../handlers/NodeResolver.js';
import { ParallelForEachHandler } from '../handlers/ParallelForEachHandler.js';
import { runFailure } from '../handlers/refusedAnswer.js';
import type { LevelWalker, ResumedBranch, ResumedLevel } from '../handlers/resumedBranch.js';
import { walkResumedLevel } from '../handlers/resumedBranch.js';
import type { QueuedPause, ResumeEntry } from '../handlers/ResumeEntry.js';
import { raiseQueuedPause } from '../handlers/ResumeEntry.js';
import { RuntimeStructureManager } from '../handlers/RuntimeStructureManager.js';
import { SelectorHandler } from '../handlers/SelectorHandler.js';
import { servedPause } from '../handlers/servedPause.js';
import { loggableStageError, servedIdempotencyKey, servedStageError } from '../handlers/stageError.js';
import { StageRunner } from '../handlers/StageRunner.js';
import { refuseStopped, stopSignalOf } from '../handlers/stopSignal.js';
import { SubflowExecutor } from '../handlers/SubflowExecutor.js';
import { TraversalDepthError } from '../handlers/TraversalDepthError.js';
import type { BreakFlag } from '../handlers/types.js';
import { FlowRecorderDispatcher } from '../narrative/FlowRecorderDispatcher.js';
import { NarrativeFlowRecorder } from '../narrative/NarrativeFlowRecorder.js';
import type { FlowRecorder, IControlFlowNarrative, TraversalContext } from '../narrative/types.js';
import { type TraversalStamp, rootTraversalContext, traversalContextFor } from '../traversalContext.js';
import type {
  BranchChart,
  HandlerDeps,
  IExecutionRuntime,
  ILogger,
  NodeResultType,
  ReturnedSubflowDefinition,
  ScopeFactory,
  Selector,
  SerializedPipelineStructure,
  SnapshotOptions,
  StageFunction,
  StageNode,
  StreamHandlers,
  SubflowMountOptions,
  SubflowResult,
  SubflowTraverserFactory,
  TraversalResult,
} from '../types.js';
import { bindTraversalStage } from './bindTraversalStage.js';
import {
  type ContinuationHop,
  type HopOptions,
  type InvokerStamp,
  CONTINUE_HOP,
  isContinuationHop,
} from './continuationHop.js';
import { RunTable } from './runTable.js';
import { installPrefixedChart, mergeSubflowBindings } from './subflowBindings.js';
import { touchesRefusal } from './touchesRefusal/index.js';

export interface TraverserOptions<TOut = any, TScope = any> {
  /**
   * The graph this traverser walks — and the graph every id resolves against
   * (the node map behind every `loopTo`, the DFS fallback). `execute()`
   * starts here unless `entry` says otherwise.
   */
  root: StageNode<TOut, TScope>;
  /**
   * Where `execute()` starts when not at `root` — a resume's one-shot
   * re-entry (M2): the paused stage's stand-in, or the mount of the first
   * subflow on the pause path, each with its dispatcher's continuation
   * attached. Visited once, first, and never registered anywhere an id can
   * reach it, so a loop back to the paused stage finds the REAL stage.
   * Consumed by the first `execute()`.
   */
  entry?: StageNode<TOut, TScope>;
  /**
   * Parallel siblings' pauses waiting at this level (a resume, 9.28.0): once
   * `entry`'s chain ends, `execute()` raises the first again (the rest wait
   * behind it); a pause raised from inside the chain carries them all. Only
   * with `entry`; consumed by the first `execute()`. See `ResumeEntry`.
   */
  pendingPauses?: readonly QueuedPause[];
  /** The forks and selectors around `entry` whose table of branches this level must still build. As `pendingPauses`. */
  branchTables?: ResumedBranchTables;
  /** The branch `entry` is in, and what follows the fan-outs around it. As `pendingPauses`. */
  branch?: ResumedBranch<TOut, TScope>;
  stageMap: ReadonlyMap<string, StageFunction<TOut, TScope>>;
  boundEager?: true;
  scopeFactory: ScopeFactory<TScope>;
  executionRuntime: IExecutionRuntime;
  readOnlyContext?: unknown;
  /** Execution environment — propagates to subflows automatically. */
  executionEnv?: import('../../engine/types.js').ExecutionEnv;
  throttlingErrorChecker?: (error: unknown) => boolean;
  streamHandlers?: StreamHandlers;
  scopeProtectionMode?: ScopeProtectionMode;
  subflows?: Record<string, { root: StageNode<TOut, TScope> }>;
  narrativeEnabled?: boolean;
  buildTimeStructure?: SerializedPipelineStructure;
  logger: ILogger;
  signal?: AbortSignal;
  /** Pre-configured FlowRecorders to attach when narrative is enabled. */
  flowRecorders?: FlowRecorder[];
  /**
   * Pre-configured narrative generator. If provided, takes precedence over
   * flowRecorders and narrativeEnabled. Used by the subflow traverser factory
   * to share the parent's narrative generator with subflow traversers.
   */
  narrativeGenerator?: IControlFlowNarrative;
  /**
   * Maximum nested executeNode depth (tree nesting — branch/fork dispatch and
   * dynamic recursion, NOT linear chains or loop iterations, which run flat).
   * Defaults to FlowchartTraverser.MAX_EXECUTE_DEPTH (500).
   */
  maxDepth?: number;
  /**
   * Maximum loop iterations per node (the ContinuationResolver guard).
   * Defaults to DEFAULT_MAX_ITERATIONS (1000). Propagated to subflow
   * traversers. Must be >= 1.
   */
  maxIterations?: number;
  /**
   * When this traverser runs inside a subflow, set this to the subflow's ID.
   * Propagated to TraversalContext so narrative entries carry the correct subflowId.
   */
  parentSubflowId?: string;
  /**
   * When this traverser runs inside a subflow, the runtimeStageId of the
   * subflow MOUNT stage in the parent traverser. Used as the
   * `parentRuntimeStageId` fallback for stages whose StageContext has no
   * parent (the subflow's own root context is created fresh by
   * SubflowExecutor) so runtime ancestor chains cross subflow boundaries
   * (RFC-003 D1).
   */
  parentMountRuntimeStageId?: string;
  /** @internal Actual runtime mount ancestry for the owning log, not static subflowPath. */
  emitDrillPath?: readonly string[];
  /** Shared execution counter from parent traverser. Subflows continue the parent's numbering. */
  executionCounter?: { value: number };
  /**
   * Shared per-run visit-count map (keyed by stageId) from the parent traverser.
   * Drives `TraversalContext.loopIteration`. Shared with subflows so a stage
   * re-entered across a subflow re-mount keeps a correct, monotonic iteration
   * count — the same single-map semantics the narrative recorder uses.
   */
  visitCounts?: Map<string, number>;
  /**
   * The resume's one-shot re-entry (M2), shared by reference with every
   * nested traverser (the execution counter's precedent): each subflow on the
   * pause path takes its captured state and its entry point exactly once, on
   * its first entry. See `ResumeEntry`. Undefined on normal `run()` paths.
   */
  resume?: ResumeEntry<TOut, TScope>;
  /**
   * Per-`executor.run()` identifier. Threaded into every TraversalContext
   * this traverser produces so recorders can scope state to a single run.
   * Subflow traversers inherit the parent's runId (the subflow is part of
   * the same run from the consumer's POV). Required field — every event
   * needs it. See `runner/runId.ts`.
   */
  runId: string;
  /**
   * The leg's correlation (10.1, `attempt/correlation.ts · resolveCorrelation`) — stamped onto every
   * TraversalContext and the snapshot, inherited by subflow traversers BY REFERENCE. Absent when the env gave none.
   */
  correlation?: RunCorrelation;
}

/**
 * Traverser-local overlay entry for a node whose stage function returned a
 * StageNode (dynamic continuation). Holds the dynamic values that earlier
 * versions wrote DIRECTLY onto the shared built-chart node — which leaked the
 * dynamic shape into every later run of the same built chart and raced
 * concurrent executors. The overlay keeps the built graph immutable: patches
 * live in a per-traverser Map keyed by `node.id` and die with the run.
 *
 * `next` is intentionally ABSENT: a dynamic `next` only ever applies to the
 * visit that produced it (the old code wrote `node.next` and restored it
 * before anything could observe the write), so it stays a local variable in
 * `executeNode` and is routed through `ContinuationResolver` directly.
 */
export interface DynamicNodePatch<TOut = any, TScope = any> {
  /**
   * Subflow mount metadata from a dynamic-subflow return. Grouped so the
   * merged view reproduces the old field-wise overwrite exactly — including
   * `subflowName`/`subflowMountOptions` becoming undefined when the dynamic
   * return omitted them. Taken off again by the mount it asks for
   * (`takeReturnedMount`): one mount per return.
   */
  subflowMeta?: {
    isSubflowRoot: true;
    subflowId: string;
    subflowName: string | undefined;
    subflowMountOptions: SubflowMountOptions | undefined;
    /**
     * The definition THIS return handed back — what its mount runs (`ReturnedSubflowDefinition`). Not read
     * from the id registry, which keeps the first definition registered under an id for the whole run.
     */
    definition: ReturnedSubflowDefinition<TOut, TScope>;
  };
  /** Dynamic fork children (replaces the built node's children for this run). */
  children?: StageNode<TOut, TScope>[];
  /** Dynamic output-based selector accompanying dynamic children. */
  nextNodeSelector?: Selector;
}

/** One visit of one node: what `executeNodeStep` was given, and the context every event of the visit carries. */
interface Visit<TOut = any, TScope = any> {
  readonly node: StageNode<TOut, TScope>;
  readonly context: StageContext;
  readonly breakFlag: BreakFlag;
  readonly branchPath: string | undefined;
  readonly traversalContext: TraversalContext;
}

/** The policy of a stage that declared none but runs on the attempt runner anyway (a run deadline): one attempt. */
const SINGLE_ATTEMPT: RetryPolicy = Object.freeze({ attempts: 1 });

/**
 * What a driver records for each stage context it runs: its NESTING depth
 * (see `FlowchartTraverser · nestingDepthOf`) and the node ids each driver
 * on its BRANCH-FRAME chain has run — its own last. A decider with its own
 * `next` hands that chain to its branch frame, so the frame can tell a loop
 * back into an enclosing driver (leave) from any other jump (stay).
 */
interface DriverFrame {
  readonly depth: number;
  readonly ran: readonly ReadonlySet<string | undefined>[];
  /** The `next`-chain ids of every decider whose branch frame encloses this driver. */
  readonly tails: readonly ReadonlySet<string | undefined>[];
}

/** What a branch frame inherits: the enclosing ran-sets, and the tails it may jump to. */
type EnclosingFrames = Pick<DriverFrame, 'ran' | 'tails'>;

/**
 * The `stageMap` of the handlers' deps: a native Map, made only for the checked mounts that ask for one. On a prototype,
 * because a getter in the deps literal is a new function for each traverser, and V8 then keeps the whole object as a
 * slow dictionary.
 */
class StageMapOnDemand<TOut, TScope> {
  constructor(private readonly table: RunTable<StageFunction<TOut, TScope>>) {}

  get stageMap(): Map<string, StageFunction<TOut, TScope>> {
    return this.table.toMap();
  }
}

export class FlowchartTraverser<TOut = any, TScope = any> {
  private readonly root: StageNode<TOut, TScope>;
  /** Where the next `execute()` starts when not at `root` — one-shot (see TraverserOptions.entry). */
  private entry: StageNode<TOut, TScope> | undefined;
  /** What a resume does around `entry` — one-shot (see TraverserOptions `branch`, `pendingPauses`, `branchTables`). */
  private around: Pick<ResumedLevel<TOut, TScope>, 'branch' | 'waiting' | 'tables'> | undefined;
  /** The resume's one-shot re-entry, shared with nested traversers. Undefined on a normal run. */
  private readonly resume: ResumeEntry<TOut, TScope> | undefined;
  private readonly stageMap: RunTable<StageFunction<TOut, TScope>>;
  private readonly boundEager: boolean;
  private readonly executionRuntime: IExecutionRuntime;
  private readonly subflows: RunTable<{ root: StageNode<TOut, TScope> }>;
  private readonly logger: ILogger;
  private readonly signal?: AbortSignal;
  /**
   * The run's deadline, epoch ms (`env.deadline`, stamped by the executor's `armRun`; a subflow inherits the env).
   * Under one, EVERY stage runs on the attempt runner, so a lone stage the deadline cuts still leaves its attempt.
   */
  private readonly deadline?: number;
  private readonly parentSubflowId?: string;
  /** RFC-003 D1: runtimeStageId of the subflow mount stage in the parent
   *  traverser. Fallback `parentRuntimeStageId` for stages whose context has
   *  no parent (the subflow root). Undefined at the top level. */
  private readonly parentMountRuntimeStageId?: string;
  private readonly emitDrillPath: readonly string[] | undefined;
  /** Validated value passed via `run({input})`. Root boundary observers
   *  receive its retained form; stage arguments keep the original data. */
  private readonly readOnlyContext?: unknown;
  /** The handlers' shared deps — its `readOnlyContext` is the leg's input snapshot, set by `execute`. */
  private readonly deps: HandlerDeps<TOut, TScope>;
  /** Per-`executor.run()` identifier. Stamped onto every TraversalContext.
   *  Inherited by subflow traversers so all events of one run share one runId. */
  private readonly runId: string;
  /** The leg's correlation — one frozen object, stamped on every TraversalContext; inherited by subflows. */
  private readonly correlation?: RunCorrelation;

  // Handler modules
  private readonly nodeResolver: NodeResolver<TOut, TScope>;
  private readonly childrenExecutor: ChildrenExecutor<TOut, TScope>;
  private readonly subflowExecutor: SubflowExecutor<TOut, TScope>;
  private readonly stageRunner: StageRunner<TOut, TScope>;
  private readonly continuationResolver: ContinuationResolver<TOut, TScope>;
  private readonly deciderHandler: DeciderHandler<TOut, TScope>;
  private readonly selectorHandler: SelectorHandler<TOut, TScope>;
  private readonly parallelForEachHandler: ParallelForEachHandler<TOut, TScope>;
  private readonly structureManager: RuntimeStructureManager;
  private readonly narrativeGenerator: IControlFlowNarrative;
  private readonly flowRecorderDispatcher: FlowRecorderDispatcher | undefined;

  // Execution state
  private subflowResults: Map<string, SubflowResult> = new Map();

  /**
   * Per-traverser set of lazy subflow IDs that have been resolved by THIS run.
   * Used instead of writing `node.subflowResolver = undefined` back to the shared
   * StageNode graph — avoids a race where a concurrent traverser clears the shared
   * resolver before another traverser has finished using it.
   */
  private readonly resolvedLazySubflows = new Set<string>();

  /**
   * Per-traverser overlay of dynamic StageNode returns, keyed by `node.id`.
   * `adoptReturnedNode` writes patches HERE instead of mutating the shared built-chart
   * node objects (same isolation convention as `resolvedLazySubflows`).
   * All engine reads of the patched fields go through the `eff*` accessors
   * below. The map dies with the traverser — one run, one overlay — so a
   * fresh executor over the same built chart always sees the original graph.
   *
   * Keyed by the node OBJECT (WeakMap), not `node.id`: a dynamic child that
   * reuses a built node's id must NOT make the built node inherit the patch
   * (id-keyed lookup caused phantom double-execution). `patchCount` is the
   * fast-path check — WeakMap has no `size`.
   */
  private readonly dynamicPatches = new WeakMap<StageNode<TOut, TScope>, DynamicNodePatch<TOut, TScope>>();
  private patchCount = 0;

  /**
   * The frame (NESTING depth + branch-frame ran-sets) of the driver that ran each stage context — depth is a
   * property of the call PATH, so it travels with the contexts, not in one
   * per-traverser counter. A nested driver (fork/selector child, a decider's
   * branch frame) sits one level below the driver that ran the context its
   * own context was created from (`StageContext.parent`) — so parallel
   * siblings share one depth, and 520 children of one fork are 520 drivers
   * at the same level (through 9.39.0 a shared counter made them 520 levels).
   *
   * Linear `next` chains, loop edges, and dynamic continuations are followed
   * ITERATIVELY inside one driver invocation, so they never add a level.
   * Only true tree recursion does: fork children, decider/selector branch
   * dispatch (when the decider has its own continuation), and unbounded
   * dynamic recursion. Prevents call-stack overflow on runaway recursive
   * composition.
   */
  private readonly _frameOf = new WeakMap<StageContext, DriverFrame>();

  /** `next`-chain ids per decider continuation head (`tailIds`). */
  private readonly _tailIds = new WeakMap<StageNode<TOut, TScope>, ReadonlySet<string | undefined>>();

  /**
   * Shared mutable execution counter — monotonic, incremented per stage execution.
   * Shared with child traversers (subflows) so indices are globally unique within a run.
   */
  private readonly _executionCounter: { value: number };

  /**
   * Shared per-run visit counts keyed by stageId — how many times each stage
   * has executed in this run. Shared with child traversers (subflows) so a
   * looped-back stage's iteration count is monotonic across subflow re-mounts,
   * matching the narrative recorder's single-map semantics. Drives
   * `TraversalContext.loopIteration`.
   */
  private readonly _visitCounts: Map<string, number>;

  /**
   * Per-instance maximum depth (set from TraverserOptions.maxDepth or the class default).
   */
  private readonly _maxDepth: number;

  /**
   * Per-instance loop-iteration limit forwarded to the ContinuationResolver
   * and propagated to subflow traversers. Undefined → resolver default (1000).
   */
  private readonly _maxIterations?: number;

  /**
   * Default maximum nested executeNode depth before an error is thrown.
   *
   * **What counts as depth (trampoline model):** `executeNode` is an iterative
   * driver — linear `next` hops, loop edges (`loopTo`/dynamic next), and
   * dynamic-subflow re-entry are followed in a flat loop and consume NO depth.
   * Depth grows only with true tree nesting: one level for a fork's or
   * selector's children, one per decider branch dispatch that must return to
   * its invoker (decider with its own `next`). A subflow mount consumes no
   * depth: `mountStep` hands it to `SubflowExecutor`, and the subflow body runs on
   * a FRESH traverser whose root context has no parent, so it starts again at
   * depth 1. Nesting subflows inside subflows is not bounded by this cap.
   *
   * 500 therefore covers any realistic chart — it bounds nesting within one
   * traverser, not chain length or loop count. Loops are bounded by
   * `ContinuationResolver`'s independent iteration limit (default 1000,
   * configurable via `RunOptions.maxIterations`), which is now the binding
   * constraint for loop-heavy pipelines.
   *
   * Parallel siblings share their parent's depth + 1 — a fork or selector of any width is
   * one level, never one level per child.
   *
   * @remarks Not safe for concurrent `.execute()` calls on the same instance (the break flag
   * and the resolver's loop counts are per instance). Use a separate `FlowchartTraverser` per
   * concurrent execution. `FlowChartExecutor.run()` always creates a fresh traverser per call.
   */
  static readonly MAX_EXECUTE_DEPTH = 500;

  constructor(opts: TraverserOptions<TOut, TScope>) {
    const maxDepth = opts.maxDepth ?? FlowchartTraverser.MAX_EXECUTE_DEPTH;
    if (maxDepth < 1) throw new Error('FlowchartTraverser: maxDepth must be >= 1');
    this._maxDepth = maxDepth;
    if (opts.maxIterations !== undefined && opts.maxIterations < 1) {
      throw new Error('FlowchartTraverser: maxIterations must be >= 1');
    }
    this._maxIterations = opts.maxIterations;
    this._executionCounter = opts.executionCounter ?? { value: 0 };
    this._visitCounts = opts.visitCounts ?? new Map();
    this.root = opts.root;
    this.boundEager = opts.boundEager === true;
    this.entry = opts.entry;
    if (opts.entry && (opts.branch || opts.pendingPauses || opts.branchTables)) {
      this.around = { branch: opts.branch, waiting: opts.pendingPauses, tables: opts.branchTables };
    }
    this.resume = opts.resume;
    // Tables of THIS traverser: what it adds while it runs (lazy charts, returned sub-flowcharts, the charts of a
    // batch) must not reach the FlowChart object, which concurrent runs share, nor the parent or a sibling. A chart's
    // own tables are copied, once per run. A parent's are taken as they stand now, by reference: see runTable.
    this.stageMap = RunTable.from(opts.stageMap);
    this.executionRuntime = opts.executionRuntime;
    this.subflows = RunTable.fromRecord(opts.subflows);
    this.logger = new GuardedLogger(opts.logger);
    this.signal = opts.signal;
    this.deadline = readDeadline(opts.executionEnv?.deadline);
    this.parentSubflowId = opts.parentSubflowId;
    this.parentMountRuntimeStageId = opts.parentMountRuntimeStageId;
    // Missing ancestry in a hand-built nested traverser is unknown, never
    // guessed as root. The normal subflow factory supplies the full path.
    const emitDrillPath =
      opts.emitDrillPath ?? (opts.parentSubflowId || opts.parentMountRuntimeStageId ? undefined : []);
    this.emitDrillPath = emitDrillPath === undefined ? undefined : Object.freeze([...emitDrillPath]);
    this.readOnlyContext = opts.readOnlyContext;
    this.runId = opts.runId;
    this.correlation = opts.correlation;

    // Structure manager (deep-clones build-time structure)
    this.structureManager = new RuntimeStructureManager();
    this.structureManager.init(opts.buildTimeStructure);

    // Narrative generator
    // Bind native producers only on the internal dispatcher; custom strategies retain precedence.
    if (opts.narrativeGenerator) {
      this.narrativeGenerator =
        opts.narrativeGenerator instanceof FlowRecorderDispatcher
          ? opts.narrativeGenerator.bindProducer(this.executionRuntime.runFrame)
          : opts.narrativeGenerator;
    } else if (opts.narrativeEnabled) {
      const dispatcher = new FlowRecorderDispatcher();
      this.flowRecorderDispatcher = dispatcher;

      // If custom FlowRecorders are provided, use them; otherwise attach default NarrativeFlowRecorder
      if (opts.flowRecorders && opts.flowRecorders.length > 0) {
        for (const recorder of opts.flowRecorders) {
          dispatcher.attach(recorder);
        }
      } else {
        dispatcher.attach(new NarrativeFlowRecorder());
      }

      this.narrativeGenerator = dispatcher.bindProducer(this.executionRuntime.runFrame);
    } else {
      const dispatcher = new FlowRecorderDispatcher();
      this.flowRecorderDispatcher = dispatcher;
      this.narrativeGenerator = dispatcher.bindProducer(this.executionRuntime.runFrame);
    }

    // Build shared deps bag
    const deps = this.createDeps(opts);
    this.deps = deps;

    // Build O(1) node ID map from the root graph (avoids repeated DFS on every loopTo()).
    // From `root`, never from `entry`: a resume's stand-in carries the paused
    // stage's id, and a loop back to that id must find the REAL stage.
    const nodeIdMap = this.buildNodeIdMap(opts.root);

    // Initialize handler modules.
    // NodeResolver's DFS fallback resolves loop targets against the LIVE
    // runtime shape, so it reads children through the dynamic-patch overlay
    // (a loop can target a node added by a dynamic StageNode return).
    this.nodeResolver = new NodeResolver(deps, nodeIdMap, (n) => this.effChildren(n));
    this.childrenExecutor = new ChildrenExecutor(deps, this.executeNode.bind(this));
    this.stageRunner = new StageRunner(deps);
    this.continuationResolver = new ContinuationResolver(
      deps,
      this.nodeResolver,
      (nodeId, count) => this.structureManager.updateIterationCount(nodeId, count),
      this._maxIterations,
    );
    this.deciderHandler = new DeciderHandler(deps);
    this.selectorHandler = new SelectorHandler(deps, this.childrenExecutor);
    this.subflowExecutor = new SubflowExecutor(deps, this.createSubflowTraverserFactory(opts));
    this.parallelForEachHandler = new ParallelForEachHandler(deps, this.childrenExecutor, {
      prefixNodeTree: (n, prefix) => this.prefixNodeTree(n, prefix),
      registerBranchSubflow: (subflowId, root, chart) => this.registerBranchSubflow(subflowId, root, chart),
      branchSharedState: (subflowId) => this.branchSharedState(subflowId),
      recordBranchStructure: (nodeId, branches) => this.structureManager.updateDynamicChildren(nodeId, branches),
    });
  }

  /**
   * Create a factory that produces FlowchartTraverser instances for subflow execution.
   * Captures parent config in closure — SubflowExecutor provides subflow-specific overrides.
   * Each subflow gets a full traverser, with every kind of step (deciders, selectors, loops, etc.).
   */
  private createSubflowTraverserFactory(
    parentOpts: TraverserOptions<TOut, TScope>,
  ): SubflowTraverserFactory<TOut, TScope> {
    // The tables are read when the factory is CALLED, not here: a child sees what this run has added by the time the
    // child starts (its own lazy chart, for one), and nothing that is added later.
    const { stageMap, subflows, narrativeGenerator } = this;

    return (subflowOpts) => {
      // A returned definition is self-contained: inside its own mount its stage functions and its
      // nested sub-flowcharts win over the run's entries of the same name (which may be an earlier
      // definition's). Everything it does not define still comes from the run's maps.
      const own = subflowOpts.definition;
      const eager = subflowOpts.eager;
      const traverser = new FlowchartTraverser<TOut, TScope>({
        root: subflowOpts.root,
        ...(subflowOpts.entry && { entry: subflowOpts.entry }), // a resume hop's entry point
        ...(subflowOpts.pendingPauses && { pendingPauses: subflowOpts.pendingPauses }),
        ...(subflowOpts.branchTables && { branchTables: subflowOpts.branchTables }),
        ...(subflowOpts.branch && { branch: subflowOpts.branch }),
        ...(eager && { boundEager: true }),
        stageMap: eager?.stageMap ?? (own?.stageMap ? stageMap.with(own.stageMap) : stageMap),
        scopeFactory: parentOpts.scopeFactory,
        executionRuntime: subflowOpts.executionRuntime,
        readOnlyContext: subflowOpts.readOnlyContext,
        executionEnv: parentOpts.executionEnv,
        throttlingErrorChecker: parentOpts.throttlingErrorChecker,
        streamHandlers: parentOpts.streamHandlers,
        scopeProtectionMode: parentOpts.scopeProtectionMode,
        subflows:
          eager?.subflows ??
          (own?.subflows
            ? subflows.with(Object.entries(own.subflows as Record<string, { root: StageNode<TOut, TScope> }>))
            : subflows
          ).asRecord(),
        narrativeGenerator, // Share parent's — all events flow to one place
        logger: parentOpts.logger,
        signal: parentOpts.signal,
        maxDepth: this._maxDepth,
        ...(this._maxIterations !== undefined && { maxIterations: this._maxIterations }),
        parentSubflowId: subflowOpts.subflowId,
        // RFC-003 D1: the mount stage's runtimeStageId — parent fallback for
        // the subflow's root stage so ancestor chains cross the boundary.
        parentMountRuntimeStageId: subflowOpts.parentMountRuntimeStageId,
        emitDrillPath:
          this.emitDrillPath !== undefined && subflowOpts.parentMountRuntimeStageId
            ? [...this.emitDrillPath, subflowOpts.parentMountRuntimeStageId]
            : undefined,
        executionCounter: this._executionCounter, // Share counter — subflow continues global numbering
        visitCounts: this._visitCounts, // Share visit counts — loopIteration stays monotonic across subflow re-mounts
        runId: this.runId, // Subflow inherits parent's runId — same logical run
        ...(this.correlation && { correlation: this.correlation }), // …and its correlation, by reference
        // Share the resume's one-shot re-entry BY REFERENCE, so a hop taken
        // at any depth is taken for the whole run — and nested
        // SubflowExecutors can take the deeper hops (e.g. Sequence(Agent(...))
        // where the inner Agent subflow paused).
        ...(this.resume && { resume: this.resume }),
      });

      return {
        execute: () => traverser.execute(),
        getSubflowResults: () => traverser.getSubflowResults(),
        getBreakState: () => traverser.getBreakState(),
      };
    };
  }

  private createDeps(opts: TraverserOptions<TOut, TScope>): HandlerDeps<TOut, TScope> {
    return Object.assign(new StageMapOnDemand(this.stageMap), {
      root: this.root,
      executionRuntime: this.executionRuntime,
      scopeFactory: opts.scopeFactory,
      subflows: this.subflows.asRecord(),
      throttlingErrorChecker: opts.throttlingErrorChecker,
      streamHandlers: opts.streamHandlers,
      scopeProtectionMode: opts.scopeProtectionMode ?? 'error',
      // The leg's ONE owned frozen input snapshot is taken when the leg STARTS
      // (`execute`), never here: a getter on the input must not run at construction.
      readOnlyContext: undefined,
      executionEnv: opts.executionEnv,
      narrativeGenerator: this.narrativeGenerator,
      logger: this.logger,
      signal: opts.signal,
      ...(this.resume && { resume: this.resume }),
    });
  }

  // ─────────────────────── Public API ───────────────────────

  /**
   * Holds the top-level break flag for the duration of `execute()`. Kept as
   * a field (not a local) so `getBreakState()` can surface the final state
   * for callers like `SubflowExecutor` that implement `propagateBreak`.
   */
  private _topBreakFlag: { shouldBreak: boolean; reason?: string } = { shouldBreak: false };

  async execute(branchPath?: string): Promise<TraversalResult> {
    // ONE owned frozen input snapshot per leg (run, resume, subflow mount), taken as the
    // leg starts — never at construction (an executor constructs a traverser it may never
    // run): every scope of the leg gets it, so each pays O(root keys), not O(input).
    this.deps.readOnlyContext = snapshotRunInput(this.readOnlyContext);
    const context = this.executionRuntime.rootStageContext;
    this._topBreakFlag = startBreakState(this.executionRuntime.runFrame);
    // The entry is one-shot: the first execute() starts there, never again —
    // and so are the sibling pauses waiting behind it.
    const start = this.entry ?? this.root;
    const around = this.around;
    this.entry = undefined;
    this.around = undefined;
    for (const { batch } of around?.branch?.fanOuts ?? []) {
      if (batch) this.parallelForEachHandler.showItems(batch.node, around!.tables!.size(batch.node.id));
    }
    const walk = (): Promise<TraversalResult> =>
      around
        ? walkResumedLevel({ entry: start, context, breakFlag: this._topBreakFlag, ...around }, this.levelWalker())
        : this.executeNode(start, context, this._topBreakFlag, branchPath ?? '');

    // Fire onRunStart ONLY at the top-level traversal — subflow traversers
    // already produce onSubflowEntry/onSubflowExit pairs, so emitting run
    // events for them would double-bracket the boundary stream. The
    // top-level traverser is the one without a parentSubflowId.
    const isTopLevel = this.parentSubflowId === undefined;
    // Synthetic TraversalContext for run.entry / run.exit. Fields use
    // root-stage defaults (stageId='__root__', runtimeStageId='__root__#0',
    // depth 0) so the runId is reliably available on run events without
    // forcing recorders to handle `traversalContext === undefined`.
    const rootContext = rootTraversalContext(this.runId, this.correlation);
    const redactionRule = context.getRedactionRule();
    if (isTopLevel) {
      // Retain at the boundary, before dispatch or deferred capture — the
      // same owner as subflow entry, not a recorder-local scrub or later walk.
      // Under a policy the walk reads the leg's ONE snapshot (taken above), never the live input
      // a second time; without one the event carries the input as it always has.
      const input =
        redactionRule && !redactionRule.isInert()
          ? redactionRule.retainBoundary(this.deps.readOnlyContext)
          : this.readOnlyContext;
      this.narrativeGenerator.onRunStart(input, rootContext);
    }

    // Top-level runs close their boundary SYMMETRICALLY: every onRunStart
    // is followed by exactly one onRunEnd (clean) or onRunFailed (error).
    // Without the catch, a thrown run fired onRunStart then nothing — a
    // monitor couldn't tell "still running" from "crashed." Pause is NOT
    // an error (it's expected suspension), so it skips onRunFailed and
    // re-throws untouched. The stage-level catch already recorded the
    // failing stage (onError + commit); this adds the run-level terminal
    // signal. The error still propagates — this is observation, not
    // recovery. Subflow traversers don't fire run events; their errors
    // bubble up and surface here at the top level.
    if (!isTopLevel) {
      return walk();
    }
    let result: TraversalResult;
    let retainedResult: TraversalResult;
    try {
      result = await walk();
      this.resume?.refusal.check();
      // Read the shared rule now so marks made during execution apply to
      // this event. A scrub failure closes the run as failed, never raw.
      retainedResult = redactionRule ? redactionRule.retainBoundary(result) : result;
    } catch (thrown: unknown) {
      const error = runFailure(this.deps, context, thrown);
      if (!isPauseSignal(error)) {
        this.narrativeGenerator.onRunFailed(
          servedStageError(context, error, true),
          rootContext,
          context.failureState.announce(error),
        );
      }
      throw error;
    }
    this.narrativeGenerator.onRunEnd(retainedResult, rootContext);
    return result;
  }

  /** The state that a branch made by this run ended with. */
  private branchSharedState(subflowId: string): Record<string, unknown> | undefined {
    return this.subflowResults.get(subflowId)?.treeContext?.globalContext as Record<string, unknown> | undefined;
  }

  /** What a resume that goes on inside a branch needs of this traverser (`handlers/resumedBranch.ts`). */
  private levelWalker(): LevelWalker<TOut, TScope> {
    return {
      run: (node, context, breakFlag, branchPath) => this.executeNode(node, context, breakFlag, branchPath),
      moveOn: ({ from, next }, last, branchPath) =>
        this.moveTo(next, {
          node: from,
          context: last,
          branchPath,
          traversalContext: traversalContextFor(this.identityOf(last)),
        }),
      land: ({ node: step, next }, ended, last, branchPath) => {
        const node = this.parallelForEachHandler.landing(step, next, ended);
        return { node, context: last.createNext(branchPath, node.name, node.id) };
      },
      stateOf: (id) => this.branchSharedState(id),
      askWaiting: (waiting, context) => {
        // A step whose time limit had passed may have refused its answer meanwhile. Then nobody is asked.
        this.resume?.refusal.check();
        const { pause, stageName } = waiting[0];
        this.narrativeGenerator.onPause(
          stageName,
          pause.pausedStageId,
          servedPause(context, pause.pauseData),
          pause.subflowPath,
          // This leg re-raised a queued sibling; it did not execute that sibling again. Keep the original
          // pausedExecution on the signal, and stamp this notification with the current leg's root identity.
          rootTraversalContext(this.runId, this.correlation),
        );
        return raiseQueuedPause(waiting);
      },
      // The fan-out ran in the leg that paused, so the notice carries this leg's own identity.
      branchFailed: (branch, context, error) =>
        reportBranchFailure(this.deps, branch, context, error, rootTraversalContext(this.runId, this.correlation)),
      endsTheRun: (error) => this.signal?.aborted === true || endsTheRun(this.deps, error),
    };
  }

  /**
   * Break state captured at the top-level of the most recent `execute()`.
   * `shouldBreak` is true when a stage called `scope.$break(reason)`; the
   * optional `reason` carries the string passed to `$break`.
   *
   * Used by `SubflowExecutor` to propagate an inner subflow's break up to
   * the parent traverser when the mount sets `propagateBreak: true`.
   */
  getBreakState(): { shouldBreak: boolean; reason?: string } {
    return { ...this._topBreakFlag };
  }

  getRuntimeStructure(): SerializedPipelineStructure | undefined {
    return this.structureManager.getStructure();
  }

  getSnapshot(options?: SnapshotOptions) {
    // Stamp the run's id onto the runtime snapshot here — the traverser is
    // the single authority for `runId` (it already stamps the same value on
    // every TraversalContext/event), while the runtime is run-agnostic
    // memory (its getSnapshot returns Omit<RuntimeSnapshot, 'runId'>).
    // Fresh per run() AND per resume() — see runner/runId.ts.
    // The correlation rides beside it, from the same authority — present only when the leg has one.
    return {
      ...this.executionRuntime.getSnapshot(options),
      runId: this.runId,
      ...(this.correlation && { correlation: this.correlation }),
    };
  }

  getRuntime() {
    return this.executionRuntime;
  }

  setRootObject(path: string[], key: string, value: unknown) {
    this.executionRuntime.setRootObject(path, key, value);
  }

  getBranchIds() {
    return this.executionRuntime.getPipelines();
  }

  getRuntimeRoot(): StageNode {
    return this.root;
  }

  getSubflowResults(): Map<string, SubflowResult> {
    return this.subflowResults;
  }

  getNarrative(): string[] {
    return this.narrativeGenerator.getSentences();
  }

  /** Global recorder backend when constructed here; component dispatch may exist with prose disabled. */
  getFlowRecorderDispatcher(): FlowRecorderDispatcher | undefined {
    return this.flowRecorderDispatcher;
  }

  // ─────────────────────── Core Traversal ───────────────────────

  /**
   * Build an O(1) ID→node map from the root graph.
   * Used by NodeResolver to avoid repeated DFS on every loopTo() call.
   * Iterative worklist (no recursion) so arbitrarily long chains index fully;
   * the `map.has` guard handles cyclic refs. First concrete node wins per ID —
   * worklist order matches the old recursive pre-order (children, then next).
   * Dynamic subflows and lazy-resolved nodes are added to stageMap at runtime but not to this map —
   * those use the DFS fallback in NodeResolver.
   */
  private buildNodeIdMap(root: StageNode<TOut, TScope>): Map<string, StageNode<TOut, TScope>> {
    const map = new Map<string, StageNode<TOut, TScope>>();
    const stack: StageNode<TOut, TScope>[] = [root];
    while (stack.length > 0) {
      const node = stack.pop()!;
      const indexed = nativeMountPort.index?.(node) ?? node;
      if (indexed.isLoopRef || map.has(indexed.id)) continue;
      map.set(indexed.id, node);
      // LIFO preserves recursive pre-order: children before next, first child first.
      if (indexed.next) stack.push(indexed.next as StageNode<TOut, TScope>);
      if (indexed.children)
        for (let i = indexed.children.length - 1; i >= 0; i--) {
          stack.push(indexed.children[i] as StageNode<TOut, TScope>);
        }
    }
    return map;
  }

  private getStageFn(node: StageNode<TOut, TScope>): StageFunction<TOut, TScope> | undefined {
    if (typeof node.fn === 'function') return node.fn as StageFunction<TOut, TScope>;
    // Primary: look up by id (stable identifier, keyed by FlowChartBuilder)
    const byId = this.stageMap.get(node.id);
    if (byId !== undefined) return byId;
    // Fallback: look up by name (supports hand-crafted stageMaps in tests and advanced use)
    return this.stageMap.get(node.name);
  }

  // ─────────────── Dynamic-patch overlay accessors ───────────────
  //
  // Every engine read of a field that `adoptReturnedNode` can patch (children,
  // nextNodeSelector, subflow meta) goes through these. Fast path: charts
  // with no dynamic returns never allocate and pay one `size === 0` check.

  private getPatch(node: StageNode<TOut, TScope>): DynamicNodePatch<TOut, TScope> | undefined {
    if (this.patchCount === 0) return undefined;
    return this.dynamicPatches.get(node);
  }

  private getOrCreatePatch(node: StageNode<TOut, TScope>): DynamicNodePatch<TOut, TScope> {
    let patch = this.dynamicPatches.get(node);
    if (!patch) {
      patch = {};
      this.dynamicPatches.set(node, patch);
      this.patchCount++;
    }
    return patch;
  }

  /** Effective children: dynamic patch first, then the built node's children. */
  private effChildren(node: StageNode<TOut, TScope>): StageNode<TOut, TScope>[] | undefined {
    return this.getPatch(node)?.children ?? node.children;
  }

  /** Effective output-based selector: dynamic patch first, then the built node's. */
  private effSelector(node: StageNode<TOut, TScope>): Selector | undefined {
    return this.getPatch(node)?.nextNodeSelector ?? node.nextNodeSelector;
  }

  /** Effective subflow-root marker (true when a dynamic subflow was patched on). */
  private effIsSubflowRoot(node: StageNode<TOut, TScope>): boolean | undefined {
    const meta = this.getPatch(node)?.subflowMeta;
    return meta ? true : node.isSubflowRoot;
  }

  /** Effective subflow id (patched verbatim by a dynamic subflow return). */
  private effSubflowId(node: StageNode<TOut, TScope>): string | undefined {
    const meta = this.getPatch(node)?.subflowMeta;
    return meta ? meta.subflowId : node.subflowId;
  }

  /**
   * Take a returned sub-flowchart's mount off the overlay: the definition this node's stage function
   * returned on this visit, or undefined when it returned none. The mount runs once, for the return that
   * asked for it.
   */
  private takeReturnedMount(node: StageNode<TOut, TScope>): ReturnedSubflowDefinition<TOut, TScope> | undefined {
    const patch = this.getPatch(node);
    const meta = patch?.subflowMeta;
    if (!patch || !meta) return undefined;
    patch.subflowMeta = undefined;
    return meta.definition;
  }

  /**
   * Materialize the effective view of a node — field-identical to what the
   * pre-overlay code produced by mutating the shared node. Used where a node
   * is handed to a helper executor (NodeResolver / SubflowExecutor /
   * ChildrenExecutor) so helpers never read stale built fields. Returns the
   * node itself (no allocation) when it carries no patch.
   */
  private effNode(node: StageNode<TOut, TScope>): StageNode<TOut, TScope> {
    const patch = this.getPatch(node);
    if (!patch) return node;
    const merged = copyStageNode(node);
    if (patch.subflowMeta) {
      merged.isSubflowRoot = true;
      merged.subflowId = patch.subflowMeta.subflowId;
      merged.subflowName = patch.subflowMeta.subflowName;
      merged.subflowMountOptions = patch.subflowMeta.subflowMountOptions;
    }
    if (patch.children) merged.children = patch.children;
    if (patch.nextNodeSelector) merged.nextNodeSelector = patch.nextNodeSelector;
    return merged;
  }

  /**
   * THE single funnel every stage function passes through — linear stages
   * (`stageStep`), decider stages and selector stages (their handlers are handed
   * this method as `runStage`), and by extension fork children and
   * subflow-internal stages, which re-enter `stageStep` in their own traverser.
   *
   * Which is exactly why a declared `retry` policy is honoured HERE and
   * nowhere else: one call gives `retry` to every stage kind that has a
   * function to retry. The loop itself is the attempt runner's
   * (`attempt/runner.ts · runAttempts`, 10.1 — one runner, one record); this
   * method hands it the engine's half: one attempt (`StageRunner · run`, a
   * fresh scope each time), the discard between attempts
   * (`StageContext · discardStaged` — the runner cannot reach a frame), the
   * served form of an attempt's error (`servedStageError`, the run's
   * redaction rule), and where each record goes (the frame, for the
   * execution tree; `onAttempt` and `onStageRetry`, for recorders).
   *
   * NOT `async`, on purpose — the microtask shape of a stage is part of what
   * the engine keeps byte-identical (parallel siblings settle in the order
   * they always did):
   *   - no policy (or `attempts: 1`, a declared-but-off policy): one call
   *     through an async frame ({@link runStageOnce}), exactly the pre-10.1
   *     shape — and no attempt is recorded;
   *   - a policy: the runner's own promise, whose one await per attempt is the
   *     same one await the 9.15 loop had.
   */
  private executeStage(
    node: StageNode<TOut, TScope>,
    stageFunc: StageFunction<TOut, TScope>,
    context: StageContext,
    breakFn: () => void,
    traversalContext?: TraversalContext,
  ): Promise<TOut> {
    // runtimeStageId is assigned in stampVisit() before traversalContext creation,
    // ensuring scope events and flow events use the same value. It does NOT
    // change across attempts: attempts are internal to ONE stage execution —
    // one runtimeStageId, one execution index, one final CommitBundle.
    // The ceiling is the runner's own reading (`attemptCeiling`), so the gate
    // and the series can never disagree about whether this stage retries.
    // A stage runs on the runner when anything about it is worth an attempt record: a retry, a cap on one attempt
    // (`timeoutMs`, even with `attempts: 1`), or a run deadline. Otherwise it keeps its pre-10.1 shape exactly.
    // The calls this stage makes (`scope.$call`, `observed()`, P2) report through the same hook as its own attempts,
    // with this execution's traversal context (and the run's correlation). Setting it moves no microtask.
    context.useAttemptReporter((record, structuredError) =>
      this.narrativeGenerator.onAttempt(node.name, node.id, record, structuredError, traversalContext),
    );
    const policy = node.retry ?? SINGLE_ATTEMPT;
    // A stage that touches an outside system (P3) always runs on the runner: every attempt says what it did there.
    let effect: EffectTarget | undefined;
    if (node.touches) {
      try {
        effect = this.effectTarget(node.id, node.touches, node.retry, context);
      } catch (error: unknown) {
        // The stage fails on its error path before any attempt: nothing was sent.
        return Promise.reject(error);
      }
    }
    // A frame can be re-used by a later execution: the side-effect bookkeeping is this execution's own.
    context.beginEffects(
      effect?.idempotencyKey !== undefined &&
        (effect.recordedKey !== effect.idempotencyKey || isCarriedTouches(node.touches)),
    );
    const runs =
      attemptCeiling(policy.attempts) > 1 ||
      attemptTimeoutMs(policy.timeoutMs) !== undefined ||
      this.deadline !== undefined ||
      effect !== undefined;
    if (!runs) return this.runStageOnce(node, stageFunc, context, breakFn);
    return runAttempts((_n, attempt) => this.stageRunner.run(node, stageFunc, context, breakFn, attempt), policy, {
      series: context.runtimeStageId,
      ...(effect !== undefined && { effect }),
      signal: stopSignalOf(context, this.signal),
      ...(this.deadline !== undefined && { deadline: this.deadline }),
      // StageRunner races the attempt's signal at the stage boundary: one await per attempt, as in 9.15.
      raced: true,
      ...(this.resume && { answerRefused: () => this.resume!.refusal.of(context) !== undefined }),
      serve: (error) => servedStageError(context, error),
      // The fence: the moment an attempt ends without an answer, its scope may no longer touch the stage.
      onAbandon: (attempt) => context.endAttempt(attempt),
      // Attempt isolation: drop everything a failed attempt staged BEFORE the
      // next one starts. Nothing was applied, so there is nothing to roll
      // back — see StageContext.discardStaged().
      between: () => context.discardStaged(),
      onAttempt: (record, structuredError) => {
        context.recordAttempt(record);
        this.narrativeGenerator.onAttempt(node.name, node.id, record, structuredError, traversalContext);
      },
      // Fired BEFORE the wait: a live monitor learns "retrying in 500ms" when
      // the decision is made, not once it has already elapsed.
      onRetry: (attempt, of, delayMs, structuredError) =>
        this.narrativeGenerator.onStageRetry(
          node.name,
          node.id,
          attempt,
          of,
          delayMs,
          structuredError,
          traversalContext,
        ),
      onEnd: (summary) => context.endAttempts(summary),
      onFailure: (error, category) => {
        const identity = context.failureIdentity;
        if (identity) context.failureState.capture(error, category, identity);
      },
      // A predicate may rethrow the stage's own error: the logger gets the served form.
      onRetryOnThrew: (thrown) =>
        this.logger.warn('[footprint] retryOn predicate threw; treating the failure as final', {
          error: loggableStageError(context, thrown),
        }),
    });
  }

  /**
   * A touching stage's side-effect target for THIS execution (P3, design §3.3). The law first — a chart edited
   * after `build()` reaches the stage without the builder's refusal, so the stage asks `touchesProblem` itself (the
   * last door). Then the key: the declared rule runs ONCE per execution, before attempt 1, handed the frozen input,
   * the run id and this execution's id; its answer is admitted (`admitIdempotencyKey` — the format, never echoed) and
   * served under the run's diagnostic rule as `{ idempotencyKey }` for the records. Throws on any refusal.
   */
  private effectTarget(
    stageId: string,
    touches: StageTouches,
    retry: RetryPolicy | undefined,
    context: StageContext,
  ): EffectTarget {
    const problem = touchesProblem(touches, retry);
    if (problem !== undefined) throw new Error(`[footprint] stage '${stageId}': ${problem}`);
    const rule = touches.idempotencyKey;
    if (rule === undefined) return { system: touches.system };
    const where = `[footprint] stage '${stageId}' (touches "${touches.system}")`;
    const args = this.deps.readOnlyContext;
    // A resumed leg's root has no input — the run's does not cross a resume — so a rule that reads `args` there is
    // refused rather than handed nothing (an `order-undefined` key would make distinct operations one).
    const inputLost = this.resume !== undefined && args === undefined;
    const redaction = context.getRedactionRule();
    // A key a checkpoint carried has unknown sources here (the input it was made of did not cross the resume): it is
    // served as one made of a selected value — the placeholder under any state rule.
    let readSelected = isCarriedTouches(touches);
    const key = admitIdempotencyKey(
      where,
      rule(
        Object.freeze({
          get args(): unknown {
            if (inputLost) {
              throw new Error(
                `${where}: the run's input does not cross a resume — derive the key from state (getState) instead`,
              );
            }
            return args;
          },
          runId: this.runId,
          runtimeStageId: context.runtimeStageId,
          // Committed state, read silently (the key is not a write); a selected value taints the recorded key.
          // A frozen copy — never the committed value itself, which a rule could otherwise edit with no commit row.
          getState: (stateKey: string): unknown => {
            const value = context.getValueDirect([], stateKey);
            if (redaction && !redaction.isInert() && redaction.verdictOfRead(stateKey, value).kind !== 'clear') {
              readSelected = true;
            }
            return value !== null && typeof value === 'object' ? freezeDeep(structuredClone(value)) : value;
          },
        }),
      ),
    );
    const recordedKey = servedIdempotencyKey(context, key, args, readSelected);
    return { system: touches.system, idempotencyKey: key, recordedKey };
  }

  /** One call of a stage with no retry policy, through an async frame — the pre-10.1 microtask shape. */
  private async runStageOnce(
    node: StageNode<TOut, TScope>,
    stageFunc: StageFunction<TOut, TScope>,
    context: StageContext,
    breakFn: () => void,
  ): Promise<TOut> {
    return this.stageRunner.run(node, stageFunc, context, breakFn);
  }

  /**
   * The run-time door for nodes a stage RETURNS (its `next` chain, `children`
   * and subflow ids) — the builder never saw them, so this applies the
   * builder's refusals:
   *   - R5, ids: `ids/reservedIds.ts · refuseReservedId`, so "no user id
   *     carries a grammar delimiter" stays true by construction. Loop-ref stubs
   *     (they name an existing node) and the chart's own nodes (admitted at
   *     build; a prefixed id carries `/` on purpose) are not new ids and are
   *     skipped.
   *   - a declared `retry`: `attempt/policy.ts · retryPolicyProblem`, the rule
   *     `FlowChartBuilder · applyRetryPolicy` applies at build — `attempts`
   *     must be a whole number >= 1, never `NaN`, `Infinity` or `0`.
   *   - a `concurrency`: `handlers/inTurn.ts · inTurnProblem`, as `addParallelForEach` applies at build.
   *   - a declared `touches`: `attempt/effect.ts · touchesProblem`, the rule
   *     `FlowChartBuilder · applyTouches` applies at build — a node that
   *     touches an outside system and may retry must declare a key rule.
   *   - a declared `catchError`: `errors/caughtError.ts · catchErrorProblem`, the rule `effectDeclarations.ts ·
   *     applyCatchError` applies at build.
   * A subflow definition's own tree is a built chart and is not walked.
   */
  private admitDynamicNodes(output: unknown): void {
    if (!isStageNodeReturn(output)) return;
    const root = output as StageNode<TOut, TScope>;
    const refuse = (refusal: string | undefined) => {
      if (refusal !== undefined) throw new Error(`[footprint] dynamic StageNode: ${refusal}`);
    };
    if (root.subflowId) refuse(refuseReservedId('dynamic subflow id', root.subflowId, 'segment'));
    // The returned node is the step that returned it: that step's own rule holds, and this one would be ignored.
    if (catchErrorOf(root) !== undefined) {
      refuse(`stage '${root.id}': catchError has no effect on the node a step returns. Declare it on that step.`);
    }
    const seen = new Set<StageNode<TOut, TScope>>();
    const stack: Array<StageNode<TOut, TScope> | undefined> = [root.next, ...(root.children ?? [])];
    // The functions that run side by side: the children of anything but a decider.
    const sideBySide = new Set(root.deciderFn ? [] : root.children);
    while (stack.length > 0) {
      const n = stack.pop();
      if (!n || seen.has(n) || n.isLoopRef) continue;
      seen.add(n);
      if (n.parallelForEach?.concurrency !== undefined) {
        const problem = inTurnProblem(n.parallelForEach.concurrency);
        if (problem !== undefined) refuse(`stage '${n.id}': ${problem}`);
      }
      const catchError = catchErrorOf(n);
      if (catchError !== undefined) {
        const problem = catchErrorProblem(catchError, catchErrorSite(n, sideBySide.has(n)), n.parallelForEach?.into);
        if (problem !== undefined) refuse(`stage '${n.id}': ${problem}`);
      }
      if (n.retry) {
        const problem = retryPolicyProblem(n.retry);
        if (problem !== undefined) refuse(`stage '${n.id}': ${problem}`);
      }
      // A touching node is held to the build law (P3): no retry of an outside effect without a key rule.
      if (n.touches !== undefined) refuse(touchesRefusal(n));
      const refusal =
        refuseReservedId('dynamic stage id', n.id, 'stage') ??
        (n.subflowId ? refuseReservedId('dynamic subflow id', n.subflowId, 'segment') : undefined);
      if (refusal !== undefined) {
        // Only a SUSPECT id pays for the chart lookup: a chart node (and the
        // chart below it) was admitted at build.
        if (this.nodeResolver.findNodeById(n.id) === n) continue;
        refuse(refusal);
      }
      stack.push(n.next, ...(n.children ?? []));
      if (!n.deciderFn) for (const child of n.children ?? []) sideBySide.add(child);
    }
  }

  private async executeNode(
    node: StageNode<TOut, TScope>,
    context: StageContext,
    breakFlag: BreakFlag,
    branchPath?: string,
    enclosing?: EnclosingFrames,
  ): Promise<any> {
    // ─── Tree-depth guard ───
    // Depth is the CALL PATH's nesting, read off the context this driver was
    // handed (see `_frameOf`) — siblings never consume it. A reached cap is a
    // RUN failure: `onError` fires here (no stage ran for this node, so no
    // stage catch would) and `ChildrenExecutor` rethrows it whatever the
    // fan-out's error mode.
    const depth = this.nestingDepthOf(context);
    if (depth > this._maxDepth) {
      const error = new TraversalDepthError(this._maxDepth, node.name);
      this.narrativeGenerator.onError(node.name, thrownText(error), extractErrorInfo(error));
      throw error;
    }

    // Invoker stamps from flat decider dispatches in THIS driver — kept
    // local so nested drivers (fork children, with-next decider branches)
    // get their own windows, matching the old frame-on-stack stamping scope.
    let pendingInvokers: InvokerStamp[] | undefined;
    // Every driver remembers the nodes it ran. A decider's BRANCH FRAME
    // (decider with its own `next`; `enclosing` = the ran-sets of the drivers
    // it is nested in + the `next` chains of the deciders whose frames hold
    // it) LEAVES on a jump by id (a `loop` hop) to a node this frame did not
    // run that is either one an ENCLOSING driver already ran (a loop back) or
    // one on an enclosing decider's `next` chain (a forward jump into the
    // tail) — the hop is handed back to the decider, which follows it flat
    // at its own level and skips its `next`, so neither a loop stacks one
    // frame per pass nor a tail runs twice. Any other jump (sideways to a
    // sibling branch) stays in the frame, as through 9.39.0.
    const ranHere = new Set<string | undefined>();
    const frame: DriverFrame = {
      depth,
      ran: enclosing ? [...enclosing.ran, ranHere] : [ranHere],
      tails: enclosing?.tails ?? [],
    };
    try {
      let current = this.hop(node, context, branchPath);
      for (;;) {
        // Whatever kind of node comes next, a branch its fail-fast fan-out stopped does not start it. Nor does a
        // resumed run in which a step refused its answer.
        refuseStopped(current.context.stopSignal);
        this.resume?.refusal.check();
        nativeMountPort.enter?.(current.node, current.context, this.deps, this.getPatch(current.node));
        this._frameOf.set(current.context, frame);
        ranHere.add(current.node.id);
        const result = await this.executeNodeStep(current.node, current.context, breakFlag, current.branchPath);
        if (!isContinuationHop<TOut, TScope>(result)) {
          return result;
        }
        const loop = result.loop;
        if (enclosing !== undefined && loop !== undefined && !ranHere.has(loop === true ? result.node.id : loop)) {
          const id = loop === true ? result.node.id : loop;
          const has = (ids: ReadonlySet<string | undefined>) => ids.has(id);
          if (enclosing.ran.some(has) || enclosing.tails.some(has)) return result; // the jump leaves this frame
        }
        if (result.invokerStamp) (pendingInvokers ??= []).push(result.invokerStamp);
        current = result;
      }
    } catch (error: unknown) {
      // Replay invoker stamps most-recent-first. `setInvoker` is
      // first-write-wins, so the innermost dispatch's stamp lands — exactly
      // the old bubble-up order through nested catch frames.
      if (pendingInvokers !== undefined && isPauseSignal(error)) {
        for (let i = pendingInvokers.length - 1; i >= 0; i--) {
          error.setInvoker(pendingInvokers[i].invokerStageId);
        }
      }
      throw error;
    }
  }

  /**
   * The nesting depth a driver handed `context` runs at: one below the
   * driver that ran the context it was created from, 1 at the top (and for
   * a context whose parent no driver of this traverser ran — a subflow's
   * root, a resume's start). Read by the instrumentation in
   * `bench/depth-probe.ts` and the trampoline tests.
   */
  private nestingDepthOf(context: StageContext): number {
    const parent = context.parent;
    return (parent === undefined ? 0 : this._frameOf.get(parent)?.depth ?? 0) + 1;
  }

  /**
   * What a decider's branch frame inherits: the ran-sets of the drivers it is
   * nested in, and every enclosing decider's `next` chain plus this one's.
   */
  private branchFrameFor(context: StageContext, next: StageNode<TOut, TScope>): EnclosingFrames {
    const outer = this._frameOf.get(context);
    return { ran: outer?.ran ?? [], tails: [...(outer?.tails ?? []), this.tailIds(next)] };
  }

  /**
   * The ids on a decider's `next` chain — `next`, its `next`, … — up to a
   * loop-ref stub (a back-edge, not the tail). Cached per chain head.
   */
  private tailIds(next: StageNode<TOut, TScope>): ReadonlySet<string | undefined> {
    let ids = this._tailIds.get(next);
    if (ids === undefined) {
      const chain = new Set<string | undefined>();
      for (let n: StageNode<TOut, TScope> | undefined = next; n && !n.isLoopRef && !chain.has(n.id); n = n.next) {
        chain.add(n.id);
      }
      ids = chain;
      this._tailIds.set(next, ids);
    }
    return ids;
  }

  /** Build a flat continuation hop for the driver loop. */
  private hop(
    node: StageNode<TOut, TScope>,
    context: StageContext,
    branchPath: string | undefined,
    options?: HopOptions,
  ): ContinuationHop<TOut, TScope> {
    nativeMountPort.route?.(node, context, options);
    return { [CONTINUE_HOP]: true, node, context, branchPath, ...options };
  }

  private linearHop(
    next: StageNode<TOut, TScope>,
    context: StageContext,
    branchPath: string | undefined,
    options?: HopOptions,
  ): ContinuationHop<TOut, TScope> {
    return this.hop(next, context.createNext(branchPath as string, next.name, next.id), branchPath, options);
  }

  /**
   * Resolve a loop edge (a `loopTo` stub or a by-id dynamic next) and hop to
   * its target. The hop is flagged `loop` when the resolver followed a
   * back-reference, so a decider's branch frame can tell a loop that leaves
   * it from one that stays inside it.
   */
  private loopHop(
    loopRef: string | StageNode<TOut, TScope>,
    node: StageNode<TOut, TScope>,
    context: StageContext,
    branchPath: string | undefined,
    traversalContext?: TraversalContext,
  ): ContinuationHop<TOut, TScope> {
    const target = this.continuationResolver.resolveTarget(loopRef, node, context, branchPath, traversalContext);
    const next = this.hop(target.node, target.context, branchPath);
    if (target.node !== loopRef) next.loop = target.checkedTargetId ?? true;
    return next;
  }

  /**
   * Is the decider's own `next` the stub `loopTo` planted (or a
   * reference-only node — no fn, no children, no decider/selector, not a
   * subflow root)? The selector's and the mount's continuation ask
   * `isLoopRef` alone.
   */
  private isLoopStub(next: StageNode<TOut, TScope>): boolean {
    return (
      next.isLoopRef === true ||
      (!this.getStageFn(next) &&
        !this.effChildren(next)?.length &&
        !next.deciderFn &&
        !next.selectorFn &&
        !this.effIsSubflowRoot(next))
    );
  }

  /**
   * Execute ONE node: stamp who it is, then the one step for its kind. Returns the node's result, or a hop for the
   * driver loop to follow (every tail call is one).
   *
   * WHY it is not `async`, and hands back the step's own promise: each async frame costs the caller a turn of the
   * microtask queue, and parallel siblings settle in the order of those turns.
   */
  private executeNodeStep(
    node: StageNode<TOut, TScope>,
    context: StageContext,
    breakFlag: BreakFlag,
    branchPath?: string,
  ): Promise<any> {
    try {
      const checkedFunction = nativeMountPort.takeSuccessor?.(context)?.(node, this.getPatch(node)) as
        | StageFunction<TOut, TScope>
        | undefined;
      const visit = {
        node,
        context,
        breakFlag,
        branchPath,
        traversalContext: this.stampVisit(node, context, branchPath),
      };
      // The subflow marks go through the dynamic-patch overlay: a stage that returned a sub-flowchart comes back here,
      // and is a mount this time, without the shared node ever being changed.
      if (this.effIsSubflowRoot(node) && this.effSubflowId(node)) return this.mountStep(visit);
      // Before any check of the node's shape: it has no function, no children and no decider, because its branches do
      // not exist until `items()` runs.
      if (node.isDynamicParallel && node.parallelForEach) return this.perItemStep(visit);
      const stageFunc = checkedFunction ?? this.getStageFn(node);
      if (node.selectorFn) return this.selectorStep(visit, stageFunc);
      if (node.deciderFn) return this.deciderStep(visit, stageFunc);
      return this.stageStep(visit, stageFunc);
    } catch (error) {
      // A visit refused before its step starts rejects, and one that failed inside it does too.
      return Promise.reject(error);
    }
  }

  /**
   * Put this visit's identity on the frame, and make the context that every event of the visit carries.
   *
   * `runtimeStageId` comes first: scope events are buffered by it and flow events are flushed by it, so both must see
   * one value, before the stage runs.
   */
  private stampVisit(
    node: StageNode<TOut, TScope>,
    context: StageContext,
    branchPath: string | undefined,
  ): TraversalContext {
    if (node.description) context.description = node.description;
    if (this.effIsSubflowRoot(node)) {
      const subflowId = this.effSubflowId(node);
      if (subflowId) context.subflowId = subflowId;
      context.captureExtent?.limit('child-work-not-tracked');
    }
    context.runtimeStageId = buildRuntimeStageId(node.id, this._executionCounter.value++);
    context.bindFailureIdentity(this.runId, context.runtimeStageId);
    context.beginAttention();
    context.bindEmitOrigin(this.runId, this.emitDrillPath);
    // What the node declares (tags since 9.21.0) is set UNCONDITIONALLY, so a re-used context (a loop's next-context,
    // a resumed leg) never keeps a previous node's. `StageContext.commit` records the tags on the first bundle of this
    // execution and releases them.
    context.tags = node.tags;
    // A decider and a selector have no answer to go on without; the builder refuses the rule there, and says so.
    context.catchError = node.deciderFn || node.selectorFn ? undefined : catchErrorOf(node);
    setDeclaredOutsideInputs(context, readDeclaredOutsideInputs(node));

    // Counted for EVERY kind of step (any node can be a loop target), and shared across subflow re-mounts.
    const stageId = node.id ?? context.stageId;
    this._visitCounts.set(stageId, (this._visitCounts.get(stageId) ?? 0) + 1);

    const stamp = this.identityOf(context, stageId, node.name, branchPath);
    const traversalContext = traversalContextFor(stamp);
    bindTraversalStage(context, this.deps.executionRuntime.runFrame, node, stamp);
    return traversalContext;
  }

  /**
   * Who a step is, on every event about it: its own, and a move out of it that something else makes later
   * (`levelWalker`). Asked while the step's visit is the latest one of its stage.
   */
  private identityOf(
    context: StageContext,
    stageId = context.stageId,
    stageName = context.stageName,
    branchPath: string | undefined = context.runId,
  ): TraversalStamp {
    const visitCount = this._visitCounts.get(stageId) ?? 0;
    return {
      runId: this.runId,
      stageId,
      runtimeStageId: context.runtimeStageId,
      stageName,
      parentStageId: context.parent?.stageId,
      // RFC-003 D1: the previous execution step. A subflow's root has no parent context, so it falls back to its
      // MOUNT, and ancestor chains cross the boundary. `||`, not `??`: a parent that never ran still has `''`.
      parentRuntimeStageId: context.parent?.runtimeStageId || this.parentMountRuntimeStageId,
      // How many times THIS stage has run before in this run: undefined on the first visit, 1 on the first loop-back.
      loopIteration: visitCount > 1 ? visitCount - 1 : undefined,
      subflowId: context.subflowId ?? this.parentSubflowId,
      subflowPath: branchPath || undefined,
      ...(this.correlation && { correlation: this.correlation }),
    };
  }

  // ─────────────────────── One step per kind of node ───────────────────────

  /** A mount: load its chart if it is lazy, run it, and go on after it. */
  private async mountStep(visit: Visit<TOut, TScope>): Promise<any> {
    const { node, context, breakFlag, branchPath, traversalContext } = visit;
    // The per-traverser set is asked, not the shared node, so concurrent traversers do not race on `subflowResolver`.
    if (node.isSubflowRoot && node.subflowResolver && !this.resolvedLazySubflows.has(node.subflowId!)) {
      try {
        // A resume has loaded the charts the question was asked in: asked again, a loader could give another one.
        const chart =
          this.resume?.takeLazyChart(node.subflowId!) ?? lazyChart(node, stopSignalOf(context, this.signal));
        // Awaited only when it has to be loaded: see lazyChart.
        this.installLazyChart(node, chart instanceof Promise ? await chart : chart);
      } catch (error: unknown) {
        // The mount is the step that failed. Without this a fork went on with no event that said a branch never ran.
        // A load the deadline cut ran out of time, as a stage it cuts does.
        const category = isDeadlineReason(error) ? 'timeout' : undefined;
        if (context.catchError) writeWhereParentDoes(context);
        if (!failStage(this.deps, node, context, branchPath, traversalContext, error, { category })) throw error;
        return this.hopPast(visit);
      }
    }

    // Helpers get the EFFECTIVE node (built fields + dynamic patch), so they never read a stale built field.
    const mountNode = this.effNode(node);
    // A stage that RETURNED a sub-flowchart has already run: its own function and children are not the mount's
    // structure, and left on the view the mount would run that function as its root, again and again.
    //
    // The mount is the definition that return handed back, whole: with the sub-flowcharts nested in it, its stage
    // functions and its recorded structure. Not the id registry's, which keeps the FIRST definition under an id, so a
    // stage that builds its chart afresh on each pass would run another return's. Only a return that carried no root
    // falls back to the registry.
    //
    // Taken OFF the overlay here: on a later visit the stage function runs again and decides again.
    const returned = this.takeReturnedMount(node);
    const resolvedNode = returned?.root
      ? this.nodeResolver.mountOf(mountNode, returned.root as StageNode<TOut, TScope>)
      : this.nodeResolver.resolveSubflowReference(
          returned ? { ...mountNode, fn: undefined, children: undefined } : mountNode,
          this.boundEager,
        );

    const subflowOutput = await this.subflowExecutor.executeSubflow(
      resolvedNode,
      context,
      breakFlag,
      branchPath,
      this.subflowResults,
      traversalContext,
      returned?.root ? returned : undefined,
    );

    // A mount with `propagateBreak` whose sub-flow broke has set our flag: the step after it does not run.
    if (breakFlag.shouldBreak) return subflowOutput;
    const successor = nativeMountPort.admit?.(resolvedNode, context, stopSignalOf(context, this.signal));
    if (successor && typeof successor !== 'function')
      return this.linearHop(successor as StageNode<TOut, TScope>, context, branchPath);

    const isReference = returned !== undefined || resolvedNode !== mountNode;
    return node.next && (isReference || mountNode.children?.length) ? this.hopPast(visit, successor) : subflowOutput;
  }

  /** `addParallelForEach`: one branch per item. The handler commits the ordered results itself. */
  private async perItemStep(visit: Visit<TOut, TScope>): Promise<any> {
    const { node, context, branchPath, traversalContext } = visit;
    context.captureExtent?.limit('child-work-not-tracked');
    context.captureExtent?.limit('fanout-work-not-attested');
    const results = await this.parallelForEachHandler.run(node, context, branchPath, traversalContext);
    return node.next ? this.hopPast(visit) : results;
  }

  /** A selector: some of the branches, side by side. The handler commits, dispatches and joins. */
  private async selectorStep(
    visit: Visit<TOut, TScope>,
    stageFunc: StageFunction<TOut, TScope> | undefined,
  ): Promise<any> {
    this.admitShape(visit, stageFunc);
    const { node, context, breakFlag, branchPath, traversalContext } = visit;
    const result = await this.selectorHandler.handleScopeBased(
      node,
      stageFunc!,
      context,
      breakFlag,
      branchPath,
      this.executeStage.bind(this),
      this.executeNode.bind(this),
      traversalContext,
    );
    // A selector that broke has committed and recorded the stop: no next frame, and no loop edge.
    return node.next && !breakFlag.shouldBreak ? this.hopPast(visit) : result;
  }

  /** A decider: exactly one branch. */
  private async deciderStep(
    visit: Visit<TOut, TScope>,
    stageFunc: StageFunction<TOut, TScope> | undefined,
  ): Promise<any> {
    this.admitShape(visit, stageFunc);
    const { node, context, breakFlag, branchPath, traversalContext } = visit;
    const { next } = node;
    const dispatch = await this.deciderHandler.prepareDispatch(
      node,
      stageFunc!,
      context,
      breakFlag,
      branchPath,
      this.executeStage.bind(this),
      traversalContext,
    );

    let result: any;
    if (dispatch.kind === 'break') {
      result = dispatch.branchId;
    } else if (!next) {
      // Nothing comes after the branch, so it is a tail call: a flat hop, and a loop through its branches (an agent's
      // ReAct loop) costs no stack. The stamp keeps the decider the invoker of whatever pauses down that chain.
      return this.hop(dispatch.chosen, dispatch.branchContext, branchPath, {
        invokerStamp: { invokerStageId: node.id! },
      });
    } else {
      // The branch must end BEFORE the decider's own `next` runs: true nesting, in a nested driver (a BRANCH FRAME).
      try {
        const frame = this.branchFrameFor(context, next);
        result = await this.executeNode(dispatch.chosen, dispatch.branchContext, breakFlag, branchPath, frame);
      } catch (error: unknown) {
        if (isPauseSignal(error)) error.setInvoker(node.id!);
        throw error;
      }
      // The branch LOOPED OUT of its frame (back through this decider or further up). It never ended, so this
      // decider's `next` is not due: follow the loop flat at this level. The `next` runs once, after the pass whose
      // branch ends.
      if (isContinuationHop<TOut, TScope>(result)) return result;
    }

    if (!next || breakFlag.shouldBreak) return result;
    // Asks more than `isLoopRef`: a stub a chart was given by hand has no function either.
    if (this.isLoopStub(next)) return this.loopHop(next, node, context, branchPath, traversalContext);
    this.narrativeGenerator.onNext(node.name, next.name, next.description, traversalContext);
    return this.linearHop(next, context, branchPath);
  }

  /** Any other node: run its function if it has one, take in the node that returned, run the children, go on. */
  private async stageStep(
    visit: Visit<TOut, TScope>,
    stageFunc: StageFunction<TOut, TScope> | undefined,
  ): Promise<any> {
    this.admitShape(visit, stageFunc);
    const { node, context, breakFlag, branchPath, traversalContext } = visit;
    const { next } = node;
    const breakFn = createBreakHandler(breakFlag, context, this.deps.readOnlyContext);
    // Cooperative cancellation: a stopped run starts no further stage.
    refuseStopped(this.signal);

    let output: TOut | undefined;
    let returned: StageNode<TOut, TScope> | undefined;
    if (stageFunc) {
      const checked = nativeMountPort.checked?.(node);
      try {
        output = await this.executeStage(node, stageFunc, context, breakFn, traversalContext);
        // Inside the try: a refused node takes the stage's error path (commit, onError, rethrow).
        if (this.boundEager && !breakFlag.shouldBreak && isStageNodeReturn(output)) unavailableMountSettlement();
        if (!checked && !this.boundEager) this.admitDynamicNodes(output);
      } catch (error: unknown) {
        if (!endThrownStage(this.deps, node, context, branchPath, traversalContext, error)) throw error;
        // The step kept its error: on past its own children to the step after it. A break it asked for still holds.
        if (breakFlag.shouldBreak) this.narrativeGenerator.onBreak(node.name, traversalContext, breakFlag.reason);
        else if (next) return this.moveTo(next, visit);
        return undefined;
      }
      dropKeptError(context);
      commitStage(context, this.narrativeGenerator, node.name, traversalContext);
      this.narrativeGenerator.onStageExecuted(node.name, node.description, traversalContext, 'linear');

      if (breakFlag.shouldBreak) {
        // The reason is the stage's own `$break(reason)`, or came up through a mount's `propagateBreak`.
        this.narrativeGenerator.onBreak(node.name, traversalContext, breakFlag.reason);
        return output;
      }

      // A checked function follows its authored edge even when its return resembles a node.
      if (!checked && isStageNodeReturn(output)) {
        returned = output as StageNode<TOut, TScope>;
        output = undefined;
        // A returned sub-flowchart: this node again, as a mount.
        if (this.adoptReturnedNode(visit, returned)) return this.hop(node, context, branchPath);
      }
    }

    // Applies to this visit only, so a loop that comes back finds the built `next`.
    const returnedNext = returned?.next;
    // Read through the overlay: this visit, or an earlier one of this run, may have returned children.
    const children = this.effChildren(node);
    if (children?.length) {
      const endsHere = !next && !returnedNext;
      const results = await this.runChildren(visit, children, output, endsHere);
      if (endsHere) return results;
      if (returned) this.captureDynamicChildrenResult(node, children, context);
    }

    if (returnedNext) return this.loopHop(returnedNext, node, context, branchPath, traversalContext);
    return next ? this.moveTo(next, visit) : output;
  }

  // ─────────────────────── What the steps share ───────────────────────

  /** Refuse a node that has nothing to run, and mark its role for the debug panels. */
  private admitShape(
    { node, context, branchPath }: Visit<TOut, TScope>,
    stageFunc: StageFunction<TOut, TScope> | undefined,
  ): void {
    const hasChildren = Boolean(this.effChildren(node)?.length);
    let problem: string | undefined;
    if (!stageFunc && !node.deciderFn && !node.selectorFn && !hasChildren) {
      problem = `Node '${node.name}' must define: embedded fn OR a stageMap entry OR have children/decider`;
    } else if (node.deciderFn && !hasChildren) {
      problem = 'Decider node needs to have children to execute';
    } else if (node.selectorFn && !hasChildren) {
      problem = 'Selector node needs to have children to execute';
    }
    if (problem !== undefined) {
      logDispatchError(this.logger, branchPath, node, problem);
      throw new Error(problem);
    }
    if (stageFunc) return;
    if (node.deciderFn) context.setAsDecider();
    else if (hasChildren) context.setAsFork();
  }

  /**
   * Take in the node a stage returned: a sub-flowchart to mount, children to run, a step to go on to. It lands in the
   * traverser's own overlay and in the run's structure, NEVER on the shared node. Is it a mount?
   */
  private adoptReturnedNode({ node, context }: Visit<TOut, TScope>, returned: StageNode<TOut, TScope>): boolean {
    storedControlFor(context)?.dynamic();
    context.addLog('isDynamic', true);
    context.addLog('dynamicPattern', 'StageNodeReturn');

    if (returned.isSubflowRoot && returned.subflowDef && returned.subflowId) {
      context.addLog('dynamicPattern', 'dynamicSubflow');
      context.addLog('dynamicSubflowId', returned.subflowId);
      this.autoRegisterSubflowDef(returned.subflowId, returned.subflowDef, node.id);
      this.getOrCreatePatch(node).subflowMeta = {
        isSubflowRoot: true,
        subflowId: returned.subflowId,
        subflowName: returned.subflowName,
        subflowMountOptions: returned.subflowMountOptions,
        definition: returned.subflowDef,
      };
      this.publishReturnedSubflow(node.id, returned);
      return true;
    }

    if (returned.children) this.adoptReturnedChildren(node, context, returned, returned.children);
    if (returned.next) {
      this.structureManager.updateDynamicNext(node.id, returned.next);
      context.addLog('hasDynamicNext', true);
    }
    return false;
  }

  private adoptReturnedChildren(
    node: StageNode<TOut, TScope>,
    context: StageContext,
    returned: StageNode<TOut, TScope>,
    children: StageNode<TOut, TScope>[],
  ): void {
    for (const child of children) {
      if (child.isSubflowRoot && child.subflowDef && child.subflowId) {
        this.autoRegisterSubflowDef(child.subflowId, child.subflowDef, child.id);
        this.publishReturnedSubflow(child.id, child);
      }
    }
    if (children.length === 0) return;
    this.getOrCreatePatch(node).children = children;
    context.addLog('dynamicChildCount', children.length);
    context.addLog(
      'dynamicChildIds',
      children.map((c) => c.id),
    );
    this.structureManager.updateDynamicChildren(
      node.id,
      children,
      Boolean(returned.nextNodeSelector),
      Boolean(returned.deciderFn),
    );
    if (typeof returned.nextNodeSelector === 'function') {
      this.getOrCreatePatch(node).nextNodeSelector = returned.nextNodeSelector;
      context.addLog('hasSelector', true);
    }
  }

  /** Run a fork's children, or those its output-based selector picks. Not `async`: see {@link executeNodeStep}. */
  private runChildren(
    { node, context, branchPath, traversalContext }: Visit<TOut, TScope>,
    children: StageNode<TOut, TScope>[],
    output: TOut | undefined,
    endsHere: boolean,
  ): Promise<Record<string, NodeResultType>> {
    context.addLog('totalChildren', children.length);
    context.addLog('orderOfExecution', 'ChildrenAfterStage');
    const selector = this.effSelector(node);
    if (selector) {
      return this.childrenExecutor.executeSelectedChildren(
        selector,
        children,
        output,
        context,
        branchPath as string,
        traversalContext,
        node.failFast,
      );
    }
    const names = children.map((c) => c.name);
    context.addFlowDebugMessage(
      'children',
      `Executing all ${children.length} children in parallel: ${names.join(', ')}`,
      { count: children.length, targetStage: names },
    );
    return this.childrenExecutor.executeNodeChildren(
      this.effNode(node), // the handler reads `children` and `failFast` off the node itself
      context,
      undefined,
      branchPath,
      traversalContext,
      endsHere ? savedTable(node.id) : undefined,
    );
  }

  /**
   * A linear step's continuation, narrated. A loop reference made by `loopTo()` (the `isLoopRef` flag) goes through the
   * ContinuationResolver for id resolution, iteration tracking and the loop's own line. The resolved target comes back
   * as a hop — loop edges consume no stack, so the iteration limit (not call-stack depth) is what bounds a loop.
   */
  private moveTo(
    nextNode: StageNode<TOut, TScope>,
    { node, context, branchPath, traversalContext }: Omit<Visit<TOut, TScope>, 'breakFlag'>,
  ): ContinuationHop<TOut, TScope> {
    if (nextNode.isLoopRef) return this.loopHop(nextNode, node, context, branchPath, traversalContext);
    this.narrativeGenerator.onNext(node.name, nextNode.name, nextNode.description, traversalContext);
    context.addFlowDebugMessage('next', `Moving to ${nextNode.name} stage`, { targetStage: nextNode.name });
    return this.linearHop(nextNode, context, branchPath);
  }

  /**
   * The continuation of a mount, a selector or a per-item fan-out: its `next`, not narrated. That can be a loop
   * reference (`loopTo()`, a branch's `{ loopTo }`), which is resolved as {@link moveTo} does. A hop into the bare
   * reference ran the target's function once and ended the run.
   */
  private hopPast(
    { node, context, branchPath, traversalContext }: Visit<TOut, TScope>,
    successor?: HopOptions,
  ): ContinuationHop<TOut, TScope> | undefined {
    if (!node.next) return undefined;
    if (node.next.isLoopRef) return this.loopHop(node.next, node, context, branchPath, traversalContext);
    return this.linearHop(node.next, context, branchPath, successor);
  }

  private captureDynamicChildrenResult(
    node: StageNode<TOut, TScope>,
    children: StageNode<TOut, TScope>[],
    context: StageContext,
  ): void {
    const parentStageId = context.getStageId();

    const childStructure: any = {
      id: `${node.id}-children`,
      name: 'Dynamic Children',
      type: 'fork',
      children: children.map((c) => ({
        id: c.id,
        name: c.name,
        type: 'stage',
      })),
    };

    const childStages: Record<string, unknown> = {};
    if (context.children) {
      for (const childCtx of context.children) {
        const snapshot = childCtx.getSnapshot();
        childStages[snapshot.name || snapshot.id] = {
          name: snapshot.name,
          output: snapshot.logs,
          errors: snapshot.errors,
          metrics: snapshot.metrics,
          status: snapshot.errors && Object.keys(snapshot.errors).length > 0 ? 'error' : 'success',
        };
      }
    }

    this.subflowResults.set(node.id, {
      subflowId: node.id,
      subflowName: node.name,
      treeContext: {
        globalContext: {},
        stageContexts: childStages as unknown as Record<string, unknown>,
        history: [],
        initialState: {},
      },
      parentStageId,
      pipelineStructure: childStructure,
    });
  }

  /**
   * Register a generated `parallelForEach` branch as a subflow — OVERWRITING
   * any registration from a previous visit.
   *
   * Deliberate divergence from `autoRegisterSubflowDef`'s first-write-wins.
   * Generated segments are stable across loop iterations (`<stageId>~<index>`
   * is derived from the stage id and the branch index, neither of which
   * changes), so first-write-wins would mean a LOOPING fan-out silently
   * re-executing iteration 1's branch charts forever — even when the branch
   * factory returns a different chart each time. That is the "would not crash,
   * would silently corrupt" failure class this whole design is built to avoid,
   * so a regenerated branch always replaces its predecessor. Per-iteration
   * results stay addressable via the mount's `runtimeStageId` key, exactly as
   * for a hand-authored looping subflow.
   */
  private registerBranchSubflow(
    subflowId: string,
    root: StageNode<TOut, TScope>,
    chart: { stageMap: Map<string, StageFunction<TOut, TScope>>; subflows?: Record<string, { root: StageNode }> },
  ): void {
    installPrefixedChart(this.stageMap, this.subflows, chart, subflowId, root, true);
  }

  /** Make a lazy mount's chart part of this run: its nodes, stage functions and structure, under the mount's id. */
  private installLazyChart(node: StageNode<TOut, TScope>, chart: BranchChart): void {
    const subflowId = node.subflowId!;
    // Another path of this run reached the same mount while the chart loaded.
    if (this.resolvedLazySubflows.has(subflowId)) return;
    installPrefixedChart(this.stageMap, this.subflows, chart, subflowId, this.prefixNodeTree(chart.root, subflowId));
    this.structureManager.updateDynamicSubflow(node.id, subflowId, node.subflowName, chart.buildTimeStructure);
    // Marked for THIS traverser only: the StageNode graph is shared with concurrent traversers. A load that failed
    // is not marked, so a loop that comes back asks again.
    this.resolvedLazySubflows.add(subflowId);
  }

  /**
   * Prefix a node tree with a subflow path segment at RUN time (lazy subflows,
   * the generated branches of `addParallelForEach`) — the one prefixer,
   * `engine/graph/prefixNodeTree.ts`, which the builder calls at mount time.
   */
  private prefixNodeTree(node: StageNode<TOut, TScope>, prefix: string): StageNode<TOut, TScope> {
    return prefixNodeTree(node, prefix);
  }

  private publishReturnedSubflow(mountNodeId: string, definitionNode: StageNode<TOut, TScope>): void {
    this.structureManager.updateDynamicSubflow(
      mountNodeId,
      definitionNode.subflowId!,
      definitionNode.subflowName,
      definitionNode.subflowDef?.buildTimeStructure,
    );
  }

  private autoRegisterSubflowDef(
    subflowId: string,
    subflowDef: NonNullable<StageNode['subflowDef']>,
    mountNodeId?: string,
  ): void {
    // First-write-wins
    const isNewRegistration = !this.subflows.get(subflowId);
    if (isNewRegistration && subflowDef.root) {
      this.subflows.set(subflowId, {
        root: subflowDef.root as StageNode<TOut, TScope>,
        ...(subflowDef.buildTimeStructure ? { buildTimeStructure: subflowDef.buildTimeStructure } : {}),
      });
    }

    mergeSubflowBindings(this.stageMap, this.subflows, subflowDef);

    if (mountNodeId) {
      this.structureManager.updateDynamicSubflow(
        mountNodeId,
        subflowId,
        subflowDef.root?.subflowName || subflowDef.root?.name,
        subflowDef.buildTimeStructure,
      );
    }

    // Notify FlowRecorders only on first registration (matches first-write-wins)
    if (isNewRegistration) {
      const subflowName = subflowDef.root?.subflowName || subflowDef.root?.name || subflowId;
      this.narrativeGenerator.onSubflowRegistered(
        subflowId,
        subflowName,
        subflowDef.root?.description,
        subflowDef.buildTimeStructure,
      );
    }
  }
}
