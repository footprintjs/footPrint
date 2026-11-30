/**
 * types.ts — Type definitions and re-exports for the engine library.
 *
 * Centralizes type definitions to avoid circular dependencies.
 * Every handler receives HandlerDeps (the DI bag) instead of importing the traverser.
 */

import type { CommitBundle, LogAddress, LogOutcome, Meta } from 'foottrace';
import type { SharedMemory } from 'foottrace/write';

import type { FlowControlType, FlowMessage } from '../memory/frameTypes.js';
import type { NativeMappingBinding } from '../memory/RunFrame.js';
import type { StageContext } from '../memory/StageContext.js';
import type { ScopeProtectionMode } from '../scope/protection/types.js';
import type { TraversalResult } from './executionResults.js';
import type { StageNode } from './graph/StageNode.js';
import type { QueuedPause, ResumeEntry } from './handlers/ResumeEntry.js';
import type { IControlFlowNarrative } from './narrative/types.js';

// Re-export StageNode types for convenience
export type { Decider, Selector, StageNode } from './graph/StageNode.js';

// Re-export pause types from pause/ library
export type { FlowchartCheckpoint, PausableHandler, PauseResult } from '../pause/index.js';
export { isPauseResult, isPauseSignal, PauseSignal } from '../pause/index.js';

// ---------------------------------------------------------------------------
// Logger
// ---------------------------------------------------------------------------

/** Minimal logging contract. Mirrors Console API subset. */
export interface ILogger {
  info(message?: any, ...optionalParams: any[]): void;
  log(message?: any, ...optionalParams: any[]): void;
  debug(message?: any, ...optionalParams: any[]): void;
  error(message?: any, ...optionalParams: any[]): void;
  warn(message?: any, ...optionalParams: any[]): void;
}

/** Default console-based logger. */
/* istanbul ignore next -- trivial console delegation */
export const defaultLogger: ILogger = {
  info: (message?: any, ...args: any[]) => console.info(message, ...args),
  log: (message?: any, ...args: any[]) => console.log(message, ...args),
  debug: (message?: any, ...args: any[]) => console.debug(message, ...args),
  error: (message?: any, ...args: any[]) => console.error(message, ...args),
  warn: (message?: any, ...args: any[]) => console.warn(message, ...args),
};

// ---------------------------------------------------------------------------
// Stage Function
// ---------------------------------------------------------------------------

/** Callback that receives tokens during streaming. */
export type StreamCallback = (token: string) => void;

/**
 * The function signature for stage handlers.
 * - TOut: return type produced by the stage
 * - TScope: the scope object passed to the stage
 * - Optional 3rd parameter `streamCallback` injected for streaming stages.
 */
export type StageFunction<TOut = any, TScope = any> = (
  scope: TScope,
  breakPipeline: () => void,
  streamCallback?: StreamCallback,
) => Promise<TOut | void> | TOut | void;

/**
 * Stage function for pausable stages — return value is the pause data (any type).
 * Return non-void to pause, return void to continue normally.
 */
export type PausableStageFunction<TScope = any> = (
  scope: TScope,
  breakPipeline: () => void,
) => Promise<unknown> | unknown;

/** Factory that creates a scope instance for each stage. */
export type ScopeFactory<TScope = any> = (
  context: StageContext,
  stageName: string,
  readOnlyContext?: unknown,
  executionEnv?: ExecutionEnv,
) => TScope;

// ---------------------------------------------------------------------------
// Streaming
// ---------------------------------------------------------------------------

export type StreamTokenHandler = (streamId: string, token: string) => void;
export type StreamLifecycleHandler = (streamId: string, fullText?: string) => void;

export interface StreamHandlers {
  onToken?: StreamTokenHandler;
  onStart?: StreamLifecycleHandler;
  onEnd?: StreamLifecycleHandler;
}

// ---------------------------------------------------------------------------
// Parallel-for-each (dynamic fan-out)
// ---------------------------------------------------------------------------

/**
 * A built chart, as `addParallelForEach`'s `branch` factory returns it.
 *
 * Structurally the subset of `FlowChart` the engine needs to mount a branch —
 * declared here rather than imported so `engine/` keeps its one-way dependency
 * on `builder/`. Any `flowChart(...).build()` result satisfies it.
 */
export interface BranchChart<TOut = any, TScope = any> {
  root: StageNode<TOut, TScope>;
  stageMap: Map<string, StageFunction<TOut, TScope>>;
  subflows?: Record<string, { root: StageNode<TOut, TScope> }>;
  buildTimeStructure?: unknown;
}

/**
 * Runtime fan-out config — one branch per item, branch COUNT decided at
 * runtime from the payload. Design: docs/design/execution-control.md (D2).
 *
 * Each branch runs as a generated SUBFLOW (isolated runtime, own commit log,
 * addressable at `<stageId>~<index>` in every trace query), which is what
 * makes branches unable to corrupt each other's in-flight state.
 */
export interface ParallelForEachConfig<TItem = any, TScope = any> {
  /**
   * Picks the items to fan out over, from the live scope. Reads here are
   * tracked like any other stage read, so the fan-out's own inputs show up in
   * the trace and in a backward slice.
   */
  items: (scope: TScope) => readonly TItem[];
  /**
   * Builds the chart for ONE item. Called once per executed branch, with the
   * item and its index — close over them, or read the `item` / `index` values
   * seeded into the branch's own scope.
   */
  branch: (item: TItem, index: number) => BranchChart;
  /**
   * Hard ceiling on branches per execution. REQUIRED: an unbounded fan-out
   * driven by model output is a resource attack, so there is no default to
   * forget. Extra items do not run — the truncation is recorded, never silent.
   */
  maxBranches: number;
  /**
   * State key the ordered results array is written to on the parent scope.
   * REQUIRED — a key derived from the stage id could silently overwrite state
   * the chart already owns.
   */
  into: string;
  /**
   * Fan-out error policy — the SAME policy the existing parallel fan-out uses.
   * `true` = `Promise.all` (the first failing branch rejects the stage);
   * omitted/false = best-effort `Promise.allSettled` (every branch runs; a
   * failed branch's slot in the results array is `undefined`).
   */
  failFast?: boolean;
}

// ---------------------------------------------------------------------------
// Retry (per-stage declarative policy)
// ---------------------------------------------------------------------------

// The policy the attempt runner runs: declared once, in the attempt leaf (`attempt/types.ts`, 10.1), and named
// here so every engine and builder site keeps its import.
export type { RetryPolicy, StageTouches } from '../attempt/types.js';

// ---------------------------------------------------------------------------
// Subflow
// ---------------------------------------------------------------------------

/**
 * Controls how array values from outputMapper are merged into parent scope.
 */
export enum ArrayMergeMode {
  /** Append subflow output to existing parent array: [...existing, ...value]. Default. */
  Concat = 'concat',
  /** Overwrite parent array with subflow output. Use for Dynamic loops. */
  Replace = 'replace',
}

export interface SubflowMountOptions<TParentScope = any, TSubflowInput = any, TSubflowOutput = any> {
  inputMapper?: (parentScope: TParentScope, binding?: NativeMappingBinding) => TSubflowInput;
  /**
   * Maps subflow output back into parent scope.
   *
   * **Array merge behavior** is controlled by `arrayMerge`:
   * - `'concat'` (default): `[...existing, ...value]` — return only **delta** items
   * - `'replace'`: overwrites the parent value — return the full array
   *
   * Scalar values are always replaced regardless of `arrayMerge`.
   *
   * @example
   * ```typescript
   * // Delta mode (default) — return only new items, concat appends
   * outputMapper: (sf) => ({ messages: sf.newMessages })
   *
   * // Replace mode — return full array, parent value is overwritten
   * // Useful in Dynamic loops where the subflow recomputes the full value each iteration
   * outputMapper: (sf) => ({ toolDescriptions: sf.toolDescriptions }),
   * arrayMerge: ArrayMergeMode.Replace,
   *
   * // Scalars are fine in both modes — always replaced
   * outputMapper: (sf) => ({ status: sf.result, count: sf.total })
   * ```
   */
  outputMapper?: (
    subflowOutput: TSubflowOutput,
    parentScope: TParentScope,
    binding?: NativeMappingBinding,
  ) => Record<string, unknown>;
  /**
   * Controls how array values from outputMapper are merged into parent scope.
   * Applies only to top-level array keys. Nested arrays inside objects
   * always use append (appendToArray) regardless of this setting.
   *
   * @default ArrayMergeMode.Concat
   */
  arrayMerge?: ArrayMergeMode;

  /**
   * STRUCTURE-ONLY: the downstream stage id this branch's convergence edge
   * points to, overriding the default "converge at the next linear stage."
   *
   * When a fork/selector/decider branch carries `convergeAt`, its visualized
   * `next` edge is fired to the named stage instead of to the shared
   * convergence node its siblings use. This expresses an unequal-depth merge
   * — e.g. a `tools` slot that bypasses the `messageAPI` assembly node and
   * pairs with its output at `call-llm` (so `call-llm` reads as a 2-parent
   * merge), faithful to the Anthropic wire protocol (system+messages = the
   * message payload; tools = a separate top-level field).
   *
   * **This affects the STRUCTURE/topology graph only** — the runtime is
   * unchanged (the branch's outputs ride shared scope; the named target reads
   * them when it runs). It does NOT introduce a join barrier. The target is a
   * FORWARD stage (added later in the chain), so it is not validated at
   * branch-declaration time.
   */
  convergeAt?: string;

  /**
   * When `true`, an inner `scope.$break(reason)` call inside this subflow
   * propagates up to the parent — i.e., the parent's `breakFlag` is set
   * after the subflow exits, terminating the parent's outer loop too.
   *
   * **Default: `false`** (current behaviour — inner break stops only the
   * subflow; parent continues).
   *
   * ## When to use
   *
   * Set `propagateBreak: true` on subflow mounts that represent
   * **terminal** branches — "if this subflow fires, the outer loop is
   * done". Examples:
   *
   * - A human-review runner that takes over from an agent's tool-calling
   *   loop and produces the final response.
   * - A safety-gate subflow that halts the outer workflow when a policy
   *   violation is detected.
   * - An error-recovery subflow that restores state and then terminates.
   *
   * ## Semantics
   *
   * 1. Inside the subflow, a stage calls `scope.$break(reason)`.
   * 2. The subflow's own execution stops (normal `$break` behaviour).
   * 3. `SubflowExecutor` inspects the subflow's exit state. If
   *    `propagateBreak === true` AND the inner break fired, it forwards
   *    the break (and its reason) to the parent's `breakFlag`.
   * 4. The parent traverser sees `shouldBreak` on its next step and exits.
   * 5. A `FlowRecorder.onBreak` event fires at the parent-mount level with
   *    `propagatedFromSubflow` = the subflow's id and the inner reason.
   *
   * ## Parallel/fan-out
   *
   * A fork child runs with its own break flag, and every fan-out call site
   * passes no parent break flag to `ChildrenExecutor`. So a
   * `propagateBreak: true` subflow mounted as a fork child stops its own
   * branch only; the parent fan-out never breaks, even when every child
   * broke.
   *
   * ## outputMapper still runs
   *
   * The subflow's `outputMapper` (if supplied) ALWAYS runs before the
   * break propagates, so the subflow's partial state is still written to
   * the parent scope. This is intentional — the typical use case is an
   * "escalation" subflow whose output IS the final answer that needs to
   * land in the parent scope before the outer loop terminates. If you
   * want to suppress output mapping on break, check the break state
   * inside your `outputMapper` and return `{}` early.
   *
   * @default false
   */
  propagateBreak?: boolean;

  /**
   * Declared tags (9.21.1) for the MOUNT itself — the NAMES the author puts
   * on this mount at build time, landed by the same `applyTags` every other
   * `options.tags` site uses, with the same refusals (empty, non-string, the
   * reserved `~` marker, a duplicate, a second declaration).
   *
   * A mount is a stage that commits: its first bundle in the PARENT log is a
   * stop in `commitStops`, so `tagStops` keeps it like any tagged stage and
   * carries these names as `Stop.meta`. Stamped on that first bundle only
   * (the mount's exit bundle carries none — the once-per-execution law).
   * The subflow's OWN log is untouched: its inner stages declare their own
   * tags, and `drill(mount)` reads those off the inner log.
   *
   * This is the ONLY tag site for a fork-child mount (`addSubFlowChart`) or
   * a branch mount (`addSubFlowChartBranch`) — after those the cursor still
   * points at the parent, so `.tag()` refuses rather than mis-attribute. A
   * linear mount (`addSubFlowChartNext`) moves the cursor, so `.tag()` works
   * there too; declare in one place, not both.
   *
   * @example
   * ```typescript
   * .addSelectorFunction('Slots', pickSlots, 'slots')
   *   .addSubFlowChartBranch('memory', memoryChart, 'Memory', { tags: ['slot:memory'] })
   *   .addSubFlowChartBranch('tools', toolsChart, 'Tools', { tags: ['slot:tools'] })
   * .end()
   * ```
   */
  tags?: readonly string[];
  /** Public names of outside inputs the mount itself takes. Inner stages declare their own. */
  outsideInputs?: readonly string[];
}

export interface SubflowResult {
  subflowId: string;
  subflowName: string;
  treeContext: {
    /**
     * The subflow's final state. The traverser's record holds the LIVE heap
     * — what a plain `getSnapshot()` and the checkpoint see. Under
     * `getSnapshot({ redact: true })` the executor serves the subflow's own
     * redacted mirror here instead (9.20.0; `handlers/servedSubflowResults`),
     * which is exactly what `stateAt` folds `history` to.
     */
    globalContext: Record<string, unknown>;
    stageContexts: Record<string, unknown>;
    history: unknown[];
    /** Native source book for this invocation's own log. Memory observation only; no parent receipt applies. */
    readonly fanoutCollections?: import('../capture/subflowHandoff.js').FanoutCollections;
    readonly readSources?: import('../capture/readSources.js').EngineReadSources;
    readonly capture?: import('../capture/explainCoverage.js').ExplainCaptureNote;
    /** Identity of the local history, not its parent's log. */
    readonly logAddress?: LogAddress;
    /**
     * The subflow's OWN fold base — the state its isolated runtime started
     * from, before its first commit. The sibling of
     * `RuntimeSnapshot.initialState`, carried here so a subflow's `history`
     * can be folded offline exactly like the run's log (`stateAt`,
     * `timeTravel(...).drill(mount)`). Frozen and detached.
     *
     * Normally `{}`: a subflow's `inputMapper` seed is itself the first
     * COMMIT in `history` (the root context commits it), not a pre-run base.
     */
    initialState?: Record<string, unknown>;
  };
  parentStageId: string;
  pipelineStructure?: unknown;
  /**
   * Value-free evidence of the child state keys the output mapper observed before each
   * parent write. Present only with captureOutputHandoff: true and a committed
   * merge-back. A conservative access prefix, never proof of semantic derivation.
   * Local commit logs and readKeys remain local; follow this explicit boundary instead.
   * This in-memory/snapshot channel has no crash-safe storage receipt.
   */
  readonly inputHandoff?: import('../capture/subflowHandoff.js').InputHandoff;
  readonly outputHandoff?: import('../capture/subflowHandoff.js').OutputHandoffRecord;
}

// ---------------------------------------------------------------------------
// Subflow Traverser Factory
// ---------------------------------------------------------------------------

/**
 * The definition a stage RETURNED for its mount (`StageNode.subflowDef`): self-contained. Its mount runs
 * its `root`, resolves the sub-flowcharts nested in it from its own `subflows`, finds its stage functions in
 * its own `stageMap` first, and is recorded with its own `buildTimeStructure`. The run's id registry keeps
 * the FIRST definition registered under an id and is asked only for what the definition does not define.
 */
export type ReturnedSubflowDefinition<TOut = any, TScope = any> = NonNullable<StageNode<TOut, TScope>['subflowDef']>;

/**
 * SubflowTraverserFactory — Creates a FlowchartTraverser for subflow execution.
 *
 * Injected into SubflowExecutor to break the circular dependency:
 * FlowchartTraverser → SubflowExecutor → FlowchartTraverser.
 *
 * The factory captures parent traverser config (stageMap, scopeFactory, narrative, etc.)
 * in a closure. SubflowExecutor calls it with subflow-specific overrides (root, runtime, input).
 * The returned traverser uses the SAME 7-phase algorithm as the top-level traverser,
 * so deciders, selectors, loops, lazy subflows, and abort signals all work inside subflows.
 */
export type SubflowTraverserFactory<TOut = any, TScope = any> = (options: {
  /** Root node of the subflow (with isSubflowRoot stripped) — the graph every id inside the subflow resolves against. */
  root: StageNode<TOut, TScope>;
  /** A checked eager mount uses only these admitted compiled entries. */
  eager?: {
    stageMap: ReadonlyMap<string, StageFunction<TOut, TScope>>;
    subflows: Record<string, { root: StageNode<TOut, TScope> }>;
  };
  /** A returned definition's own stage functions and nested sub-flowcharts: they win inside its own mount. */
  definition?: Pick<ReturnedSubflowDefinition<TOut, TScope>, 'stageMap' | 'subflows'>;
  /**
   * Where the subflow's traversal starts when not at `root` — a resume's
   * one-shot re-entry (`ResumeHop.entry`): the next mount on the pause path,
   * or the paused stage's stand-in, each with its dispatcher's continuation
   * attached. Visited once, first; never resolvable by id.
   */
  entry?: StageNode<TOut, TScope>;
  /**
   * Parallel siblings' pauses waiting in this subflow (`ResumeHop.pendingPauses`,
   * 9.28.0) — raised in order once `entry`'s chain ends.
   */
  pendingPauses?: readonly QueuedPause[];
  /** Isolated execution runtime for the subflow. */
  executionRuntime: IExecutionRuntime;
  /** Mapped input from parent scope (becomes readOnlyContext for stages). */
  readOnlyContext?: unknown;
  /** Subflow identifier — used as branchPath for narrative context. */
  subflowId?: string;
  /**
   * RFC-003 D1: runtimeStageId of the subflow MOUNT stage in the parent
   * traverser. Becomes the `parentRuntimeStageId` fallback for the subflow's
   * root stage so runtime ancestor chains cross subflow boundaries.
   */
  parentMountRuntimeStageId?: string;
}) => SubflowTraverserHandle<TOut, TScope>;

/**
 * Handle returned by SubflowTraverserFactory.
 * Provides execute() + access to nested subflow results.
 */
export interface SubflowTraverserHandle<TOut = any, TScope = any> {
  /** Execute the subflow's graph using the full 7-phase traversal algorithm. */
  execute(): Promise<TraversalResult>;
  /** Collect nested subflow results (from subflows mounted inside this subflow). */
  getSubflowResults(): Map<string, SubflowResult>;
  /**
   * Final break state of the subflow after `execute()` returns.
   *
   *   - `shouldBreak: true`  → a stage inside the subflow called
   *     `scope.$break(reason)`, stopping the subflow's own traversal.
   *   - `reason`             → the optional string passed to `$break`.
   *
   * Used by `SubflowExecutor` to implement `SubflowMountOptions.propagateBreak`:
   * if the mount opts in AND the subflow broke, the parent's break flag is
   * forwarded.
   */
  getBreakState(): { shouldBreak: boolean; reason?: string };
}

// ---------------------------------------------------------------------------
// Execution Runtime Interface
// ---------------------------------------------------------------------------

export interface SnapshotOptions {
  redact?: boolean;
  /** Include any gap in the resumed traversal's child settlement history. */
  resumePrefix?: boolean;
}

/**
 * IExecutionRuntime — Interface for the runtime environment.
 *
 * Defines the contract that engine handlers need from the runner layer,
 * avoiding circular imports between engine/ and runner/.
 */
export interface IExecutionRuntime {
  /** @internal Private native leg/runtime data, never snapshot or checkpoint state. */
  runFrame?: import('../memory/RunFrame.js').RunFrame;
  globalStore: { getState(): Record<string, unknown> };
  /**
   * The redacted mirror of `globalStore` — present when the run's policy
   * keeps one (`RunPolicy.mirror`: a run with a redaction policy), else absent.
   * `SubflowExecutor` reads it to serve a subflow's state (9.20.0).
   */
  redactedStore?: SharedMemory;
  rootStageContext: StageContext;
  executionHistory: {
    list(): unknown[];
    readonly length?: number;
    readonly address?: LogAddress;
  };
  /** @internal O(1) observation of the native log's most recently landed handoff commit. */
  lastHandoffCommit?(): CommitBundle | undefined;
  /** @internal Serve this runtime's own log note. Child control has no matching acknowledgement. */
  explainSnapshot?(
    control?: undefined,
    redact?: boolean,
  ): import('../capture/explainCoverage.js').ExplainCaptureNote | undefined;
  /** @internal Close the child observation without changing legacy notes or storage. */
  finishChildExplanation?(
    status: 'completed' | 'paused' | 'failed' | 'cancelled',
    broken?: boolean,
    error?: unknown,
  ): void;
  /**
   * A fresh root frame on this runtime — its store, its log, the run's policy
   * and mirror (`ExecutionRuntime.newRoot`). `SubflowExecutor` swaps a
   * subflow's seed frame for the frame its first stage runs on with it.
   */
  newRoot(name: string, id: string): StageContext;
  getSnapshot(options?: SnapshotOptions): {
    readonly resumePrefixGap?: 'resume-prefix-unavailable';
    sharedState: Record<string, unknown>;
    executionTree: unknown;
    /** The commit log's fold base — see `RuntimeSnapshot.initialState`. */
    initialState?: Record<string, unknown>;
    commitLog: unknown[];
    readonly fanoutCollections?: import('../capture/subflowHandoff.js').FanoutCollections;
    readonly readSources?: import('../capture/readSources.js').EngineReadSources;
    readonly logAddress?: LogAddress;
    /** Dual-keyed by subflow path (last iteration) AND per-execution mount runtimeStageId
     *  (each iteration) — see RuntimeSnapshot.subflowResults / subflow-commit-visibility. */
    subflowResults?: Record<string, unknown>;
    recorders?: Array<{ id: string; name: string; data: unknown }>;
  };
  setRootObject(path: string[], key: string, value: unknown): void;
  getPipelines(): string[];
  /**
   * Where a mount's own log writes as it lands (10.1, P6) — the run's sink at this log's address plus the mount's
   * `runtimeStageId`. `undefined` when this runtime's log writes to no sink. `SubflowExecutor` hands it to the
   * nested runtime it constructs.
   */
  recordFor?(mountRuntimeStageId: string, meta?: Meta): unknown;
  /** Tell the sink this runtime's log ended (10.1, P6) — a mount's at its exit. No-op without a sink. */
  closeRecord?(outcome: LogOutcome, meta?: Meta): void;
}

// ---------------------------------------------------------------------------
// Execution Environment — read-only, propagates through nested executors
// ---------------------------------------------------------------------------

/**
 * ExecutionEnv — infrastructure values that propagate through nested executors.
 *
 * Like `process.env` for flowcharts: read-only, inherited by child executors,
 * infrastructure-only (not business logic).
 *
 * Litmus test: Created external to the flowchart + passed in for execution = env.
 * Business config for a specific flowchart = args (getArgs()).
 *
 * Intentionally a closed type — not extensible to prevent coupling between
 * parent and child flowcharts.
 */
export interface ExecutionEnv {
  /**
   * AbortSignal for cooperative cancellation across nested executors. Honoured by the engine (10.1): it ends the
   * run like `RunOptions.signal`. Under a run that has a signal or a deadline AND an env, a stage reads the run's
   * ONE effective signal here — `RunOptions.signal`, this one and the deadline's timer, composed.
   */
  readonly signal?: AbortSignal;
  /** Timeout budget in milliseconds. Readable only — the run's deadline is {@link deadline}. */
  readonly timeoutMs?: number;
  /**
   * Trace identifier for distributed tracing / observability. With `operationId` (or alone) it becomes the run's
   * `RunCorrelation`; it wins over the trace id of `traceparent`. 1–256 printable ASCII characters with no space
   * (since 10.1 anything else rejects the run with a `TypeError` naming the field — the id rides every event);
   * an empty string is no id.
   */
  readonly traceId?: string;
  /**
   * The caller's unit of work (W3C's parent-id) — part of the run's `RunCorrelation`; wins over the header's
   * parent-id. Needs a trace: `traceId` or `traceparent` (refused alone). Same character rule as `traceId`.
   */
  readonly operationId?: string;
  /**
   * A W3C `traceparent` header, usually straight from an inbound request. Parsed STRICTLY once per run — a
   * malformed one refuses the run with a `TraceparentError` naming the reason (never the header). Stages read
   * back (`$getEnv()`) exactly `RunCorrelation.traceparent` — the canonical header of the effective ids — or no
   * key when the run's correlation carries none. Correlation only: never identity or authorisation.
   */
  readonly traceparent?: string;
  /**
   * The run's deadline, epoch milliseconds (10.1) — the earliest of `RunOptions.deadline`, `now + RunOptions.timeoutMs`
   * and a deadline given here. The run's signal aborts when it passes; every attempt is capped by the time left.
   * Inherited by subflows. Read it through `scope.$attempt().timeLeftMs()`.
   */
  readonly deadline?: number;
}

// ---------------------------------------------------------------------------
// Handler Dependencies (DI bag) — was PipelineContext
// ---------------------------------------------------------------------------

/**
 * HandlerDeps — Dependency injection bag passed to all handler modules.
 *
 * Provides shared state (stageMap, runtime, scopeFactory, etc.) without
 * handlers needing to import the traverser directly. Avoids circular deps.
 */
export interface HandlerDeps<TOut = any, TScope = any> {
  stageMap: Map<string, StageFunction<TOut, TScope>>;
  root: StageNode<TOut, TScope>;
  executionRuntime: IExecutionRuntime;
  scopeFactory: ScopeFactory<TScope>;
  subflows?: Record<string, { root: StageNode<TOut, TScope> }>;
  throttlingErrorChecker?: (error: unknown) => boolean;
  streamHandlers?: StreamHandlers;
  scopeProtectionMode: ScopeProtectionMode;
  readOnlyContext?: unknown;
  /** Execution environment — propagates to subflows automatically. */
  executionEnv?: ExecutionEnv;
  narrativeGenerator: IControlFlowNarrative;
  logger: ILogger;
  signal?: AbortSignal;
  /**
   * The resume's one-shot re-entry (M2) — shared by reference with every
   * nested traverser, like the execution counter. `SubflowExecutor` asks it
   * at each subflow entry: the FIRST entry into a subflow on the pause path
   * takes that subflow's captured state (seeding the nested runtime in place
   * of the inputMapper's values — the mapper still runs for the read-only
   * args), its entry point and any sibling pauses waiting there; every later
   * entry is an ordinary one. See `ResumeEntry`. Undefined on normal `run()`
   * paths.
   */
  resume?: ResumeEntry<TOut, TScope>;
}

/** Options for FlowChartExecutor.run(). */
export interface RunOptions {
  /** AbortSignal for cooperative cancellation. Composed with `env.signal` and the deadline (10.1). */
  signal?: AbortSignal;
  /**
   * Timeout in milliseconds: the run's deadline is `now + timeoutMs`. The run aborts when it passes (rejecting with
   * `Execution timed out after <timeoutMs>ms`), stages read it as `env.deadline`, and every stage records its
   * attempt (`StageSnapshot.attempts`). Honoured beside a `signal` since 10.1 (it used to be ignored there).
   */
  timeoutMs?: number;
  /**
   * The run's deadline, epoch milliseconds (10.1) — `Date.now() + 120_000`. Same effect as `timeoutMs`; when both
   * are given, the earlier wins. A deadline already past stops the run before its first stage. A resumed leg has
   * its own: pass it again to `resume()`.
   */
  deadline?: number;
  /**
   * Runtime input data for the pipeline.
   * Becomes the readOnlyContext accessible via `scope.getArgs()`.
   * Stages cannot overwrite these keys with `setValue()`.
   */
  input?: unknown;
  /**
   * Execution environment — read-only infrastructure values that propagate
   * through nested executors (like `process.env` for flowcharts).
   * Accessible via `scope.getEnv()`. Inherited by subflows automatically.
   */
  env?: ExecutionEnv;
  /**
   * Override the maximum nested `executeNode` depth for this run.
   * Defaults to `FlowchartTraverser.MAX_EXECUTE_DEPTH` (500).
   *
   * Depth counts TREE nesting only — fork children, decider/selector branch
   * dispatch, recursive composition. Linear chains and loop iterations run
   * on a flat trampoline and never consume depth, so this rarely needs
   * raising. Must be >= 1.
   */
  maxDepth?: number;
  /**
   * Override the maximum loop iterations per node for this run (the
   * `ContinuationResolver` infinite-loop guard). Defaults to 1000.
   * This is the binding constraint for loop-heavy pipelines — raise it for
   * legitimately long loops (`loopTo` chains run with a flat stack, so high
   * values are safe; memory for state/narrative still grows per iteration).
   * Also bounds the run-total chain of function-bearing dynamic `next`
   * continuations (fresh nodes returned from stages) — a runaway dynamic
   * chain errors instead of running forever.
   * Propagates to subflows. Must be >= 1.
   */
  maxIterations?: number;
}

// ---------------------------------------------------------------------------
// Flow Control Narrative — canonical definitions live in memory/frameTypes.ts
// ---------------------------------------------------------------------------

export type { FlowControlType, FlowMessage };

// ---------------------------------------------------------------------------
// Runtime Structure Metadata (used by RuntimeStructureManager)
// ---------------------------------------------------------------------------

export interface RuntimeStructureMetadata {
  type: 'stage' | 'decider' | 'selector' | 'fork' | 'streaming' | 'subflow' | 'loop';
  subflowId?: string;
  isSubflowRoot?: boolean;
  subflowName?: string;
  /** True for an `addParallelForEach` fan-out (type stays `'fork'`). */
  isDynamicParallel?: boolean;
  isParallelChild?: boolean;
  parallelGroupId?: string;
  loopTarget?: string;
  isDynamic?: boolean;
  isLoopReference?: boolean;
  streamId?: string;
}

// ---------------------------------------------------------------------------
// Execution Results
// ---------------------------------------------------------------------------

export type {
  BranchResult,
  BranchResults,
  ExecutorResult,
  NodeResultType,
  PausedResult,
  TraversalResult,
} from './executionResults.js';

// ---------------------------------------------------------------------------
// Serialized Pipeline Structure (for visualization)
// ---------------------------------------------------------------------------

export interface SerializedPipelineNode {
  name: string;
  id: string;
  type?:
    | 'stage'
    | 'decider'
    | 'selector'
    | 'fork'
    | 'streaming'
    | 'subflow'
    | 'loop'
    | 'user'
    | 'tool'
    | 'function'
    | 'sequence';
  description?: string;
  children?: SerializedPipelineNode[];
  next?: SerializedPipelineNode;
  branches?: Record<string, SerializedPipelineNode>;
  hasDecider?: boolean;
  hasSelector?: boolean;
  hasSubtree?: boolean;
  isStreaming?: boolean;
  streamId?: string;
  isSubflowRoot?: boolean;
  subflowId?: string;
  subflowName?: string;
  loopTarget?: string;
  isLoopReference?: boolean;
  isParallelChild?: boolean;
  parallelGroupId?: string;
  isDynamic?: boolean;
  /** When true, this stage can pause execution (PausableHandler pattern). */
  isPausable?: boolean;
  /**
   * True for an `addParallelForEach` fan-out — branch COUNT decided at runtime
   * from the payload. A flag, not a type: `type` stays `'fork'` so every
   * existing consumer renders it correctly (it IS a fan-out), and a consumer
   * that wants to say "one branch per item" can read this.
   */
  isDynamicParallel?: boolean;
  /**
   * Total attempts this stage's function may run, from its declared
   * {@link RetryPolicy}. Present only when a policy was declared. The COUNT
   * only — `backoffMs` and `retryOn` can be functions, which a JSON-safe spec
   * cannot carry.
   */
  retryAttempts?: number;
  /**
   * Declared tags (9.21.0) — the names the author put on this stage at build
   * time, copied as-is. Free strings; footprintjs assigns them no meaning.
   * Absent when the stage declares none.
   */
  tags?: readonly string[];
  /** Public names of outside inputs declared on this stage. */
  outsideInputs?: readonly string[];
}

// ---------------------------------------------------------------------------
// FlowChart is defined in `../builder/types.ts`. The engine layer consumes it
// via import from there. A duplicate minimal definition previously lived here
// and caused TS confusion at composition boundaries (ComposableRunner vs
// addSubFlowChart parameter). Single source of truth now lives in builder/.
// ---------------------------------------------------------------------------

/** Alias for SerializedPipelineNode used as full structure */
export type SerializedPipelineStructure = SerializedPipelineNode & {
  branchIds?: string[];
  subflowStructure?: SerializedPipelineStructure;
  iterationCount?: number;
};
