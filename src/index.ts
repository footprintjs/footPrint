/**
 * The main door: build, run, decide, retry, pause.
 *
 * **The common import paths:**
 * ```ts
 * import { flowChart, decide, narrative } from 'footprintjs';           // main — start here
 * import { metrics, debug, manifest }     from 'footprintjs/recorders'; // recorder factories
 * import { stateAt, causalChain } from 'foottrace';     // read a finished run
 * import { RecordFrame, EventLog } from 'foottrace/write';     // write a record yourself
 * import { StageContext }                 from 'footprintjs/advanced';  // engine internals
 * ```
 *
 * @module footprintjs
 */

// ============================================================================
// Quick Start — Everything you need for 90% of use cases
// ============================================================================

/** @category Quick Start */
export type { FlowChart, StageFunction as StageHandler, StreamHandlers, SubflowResolver } from './lib/builder/index.js';

/** @category Quick Start */
export { flowChart, FlowChartBuilder, flowChartSelector } from './lib/builder/index.js';

/**
 * @category Quick Start
 *
 * Config for `.addParallelForEach()` — one branch per item, branch count
 * decided at run time from the payload. `maxBranches` and `into` are required
 * on purpose (see docs/design/execution-control.md).
 */
export type { BranchChart, ParallelForEachConfig, RetryPolicy } from './lib/builder/index.js';

/** @category Quick Start — build-time observer (twin of FlowRecorder) */
export type {
  StructureDeciderCompleteEvent,
  StructureEdgeAddedEvent,
  StructureEdgeKind,
  StructureLoopEdgeAddedEvent,
  StructureRecorder,
  StructureStageAddedEvent,
  StructureStageTaggedEvent,
  StructureSubflowMountedEvent,
} from './lib/builder/index.js';

/**
 * @category Time Budget
 *
 * `timeBudget(chart)` — the slowest a chart can take, from its declared retry policies (`attempts × timeoutMs` plus
 * the waits, summed along the slowest path), and every stage that makes a path unbounded, by name. `.budget(ms)`
 * declares the caller's contract; `build()` refuses a chart that cannot keep it. Also `chart.timeBudget()`.
 */
export type {
  BudgetAssumptions,
  BudgetStep,
  TimeBudgetOptions,
  TimeBudgetReport,
  UnboundedReason,
  UnboundedStage,
} from './lib/budget/index.js';
export { timeBudget } from './lib/budget/index.js';

/** @category Quick Start */
export type { ChartMount } from './lib/runner/describeChart.js';
/** @category Quick Start */
export { describeChart, listMounts } from './lib/runner/describeChart.js';

/** @category Quick Start */
export type { TypedStageFunction } from './lib/builder/typedFlowChart.js';

/** @category Quick Start */
export type { ScopeMethods, TypedScope } from './lib/reactive/index.js';

/** @category Quick Start */
export { narrative } from './recorders.js';

// ============================================================================
// Decision Branching — decide() / select() with evidence capture
// ============================================================================

/** @category Decision Branching */
export type {
  DecideRule,
  DecisionEvidence,
  DecisionResult,
  DefaultBranch,
  FilterOps,
  RuleEvidence,
  SelectionEvidence,
  SelectionResult,
  WhenClause,
  WhereFilter,
} from './lib/decide/index.js';

/** @category Decision Branching */
export { decide, select } from './lib/decide/index.js';

/** @category Decision Branching */
export type { DerivedRule } from './lib/decide/derive/index.js';
/** @category Decision Branching */
export { derive, ref } from './lib/decide/derive/index.js';

/**
 * `decideFromFacts` — `decide()`'s evaluation over a plain record of named facts, with no scope; its evidence keeps
 * names and operators only, never a value. `decisionRecord` projects any `DecisionEvidence` to
 * `{ strategy, by, rule?, label?, reads }`; `fixedRecord` records a choice no table made (`by: 'fixed'`).
 *
 * @category Decision Branching
 */
export type { DecisionFromFacts, DecisionRecord, DecisionVoucher } from './lib/decide/index.js';

/** @category Decision Branching */
export { decideFromFacts, decisionRecord, fixedRecord } from './lib/decide/index.js';

/** @category Errors */
export type { CatchErrorConfig, CaughtError } from './lib/errors/caughtError.js';
/** @category Errors */
export { RunInFlightError } from './lib/errors/RunInFlightError.js';
export type { TerminalFailureContext } from './lib/errors/terminalFailure.js';
export { createRunLifecycle } from './lib/runner/NativeRunLifecycle.js';
export type {
  BoundRun,
  CellValue,
  ComponentEnd,
  ComponentRun,
  ComponentSetup,
  InlineComponentRecorder,
  NativeRunOrigin,
  OwnedRun,
  PausedContinuation,
  ResumeOptions,
  RunCells,
  RunEntry,
  RunLifecycle,
  RunLifecycleOptions,
  RunPhase,
  RunSetup,
  RunSlot,
  RunView,
} from './lib/runner/RunLifecycle.js';

// ============================================================================
// Attempts — every try of a retried stage, and the decision that followed it
// ============================================================================

/**
 * @category Attempts
 *
 * One `AttemptRecord` per attempt of a stage with a declared `retry` policy, a `timeoutMs`, or a run deadline —
 * timing, outcome, failure category, and the retry-or-stop decision as `DecisionEvidence` — on the stage's
 * execution-tree node (`StageSnapshot.attempts` / `attemptSummary`) and on `FlowRecorder.onAttempt`.
 * A call a stage makes through `scope.$call` is recorded the same way (kind `'call'`), and so is an SDK's own retry
 * an adapter reports through `observed()` (`ObservedAttempt`, kind `'observed'`). `AttemptContext` is what
 * `scope.$attempt()` returns, and what a call's function gets (the attempt's signal, the time left, `observed`);
 * `LateWrite` is a write (or call) an ended attempt tried (`StageSnapshot.lateWrites`). A stage that changes an
 * outside system declares it (`StageTouches`, `.touches()`), and a call does (`CallOptions`): every attempt then
 * carries its `AttemptEffect`, and the key rule is handed an `IdempotencyKeyContext` once per execution.
 */
export type {
  AttemptCategory,
  AttemptContext,
  AttemptEffect,
  AttemptError,
  AttemptInputs,
  AttemptKind,
  AttemptNext,
  AttemptOptions,
  AttemptOutcome,
  AttemptReason,
  AttemptRecord,
  AttemptSummary,
  CallEvidence,
  CallEvidenceObservation,
  CallOptions,
  IdempotencyKeyContext,
  LateWrite,
  ObservedAttempt,
  StageTouches,
  UnknownEffectInit,
} from './lib/attempt/index.js';
/**
 * @category Attempts
 *
 * An attempt by name (`series` + `attempt`) and per-outcome counts — what recorder rows hold of attempts.
 */
export type { AttemptOutcomeCounts, AttemptRef } from './lib/recorder/attemptSeries.js';

/**
 * @category Attempts
 *
 * `attempt()` — the attempt runner for code that is not a stage (records go to its `onAttempt`); `errorCategory`
 * — the one failure classifier (seven fixed categories); `retryRules` — the one retry rule table, as `decide()`
 * rules; the attempt contract's two errors; `exponentialBackoff` / `statedWaitFirst` — deterministic builders of
 * the function a `RetryPolicy.backoffMs` takes (`BackoffSpec.maxDelayMs` caps the schedule before the jitter draw; the
 * policy's `maxBackoffMs` still caps every wait after it).
 */
export {
  attempt,
  AttemptTimeoutError,
  errorCategory,
  exponentialBackoff,
  retryRules,
  statedWaitFirst,
  UnknownEffectError,
} from './lib/attempt/index.js';
/**
 * @category Attempts
 *
 * What the backoff builders take and build: an exponential schedule (`BackoffSpec`, its `BackoffJitter`), the
 * `RetryPolicy.backoffMs` function they return (`BackoffFunction`), and the reader of a stated wait
 * (`StatedWaitReader` — a parsed `Retry-After`, in milliseconds).
 */
export type { BackoffFunction, BackoffJitter, BackoffSpec, StatedWaitReader } from './lib/attempt/index.js';

/**
 * @category Correlation
 *
 * The run's correlation (10.1): `env.traceparent` (W3C, parsed strictly) or `env.traceId` + `env.operationId`
 * become ONE frozen `RunCorrelation` per run — on `getSnapshot().correlation`, every flow event's
 * `traversalContext.correlation` and every scope and emit event's `correlation`. `parseTraceparent` /
 * `formatTraceparent` are the W3C codec; a refused header throws `TraceparentError` with a named `reason`.
 */
export type { ParsedTraceparent, RunCorrelation, TraceparentFields, TraceparentRefusal } from './lib/attempt/index.js';
export { formatTraceparent, parseTraceparent, TraceparentError } from './lib/attempt/index.js';

// ============================================================================
// Run — Execute charts and collect results
// ============================================================================

/** @category Run */
export type {
  CaptureHistoryOptions,
  CaptureHistoryReceipt,
  CaptureHistoryStatus,
  CaptureHistoryTarget,
} from './lib/runner/index.js';
export type { RunResult } from './lib/runner/index.js';

/** @category Run */
export type { FlowChartExecutorOptions } from './lib/runner/index.js';

/**
 * The crash-safe record (10.1): the executor's `sink` option, its accounting on `getSnapshot().sink`,
 * `executor.flushRecord()`'s result, and the error a run with `onFailure: 'fail'` rejects with. The port
 * (`RecordSink`, `memorySink`) is `foottrace/write`'s; the file adapter is `footprintjs/sinks`.
 * @category Run
 */
export type {
  RecordFlushResult,
  RecordSinkFailureMode,
  RecordSinkFlushMode,
  RecordSinkOption,
  RecordSinkOptions,
  RecordSinkStats,
} from './lib/runner/index.js';
/** @category Run */
export { RecordSinkError } from './lib/runner/index.js';

/**
 * The four observability dials `FlowChartExecutorOptions` inherits.
 * @category Run
 */
export type { RunDials } from './lib/memory/index.js';

/** @category Run */
export { FlowChartExecutor } from './lib/runner/index.js';

/** @category Run */
export { RunContext } from './lib/runner/index.js';

/** @category Run */
export type {
  ChartMermaidOptions,
  ChartOpenAPIOptions,
  MCPToolDescription,
  RunnableFlowChart,
} from './lib/runner/RunnableChart.js';

// ============================================================================
// Observe — Data (scope recorders, fire during stage execution)
// ============================================================================

/** @category Observe — Data */
export type {
  CommitEvent,
  ErrorEvent,
  ReadEvent,
  RedactionPolicy,
  RedactionReport,
  ScopeRecorder,
  StageEvent,
  WriteEvent,
} from './lib/scope/index.js';

/** @category Observe — Data */
export { MetricRecorder } from './lib/scope/index.js';

/** @category Observe — Data */
export { DebugRecorder } from './lib/scope/index.js';

/** @category Observe — Operation */
export { RecorderOperation } from './lib/recorder/index.js';

/**
 * @category Observe — Delivery tier (RFC-001 deferred observers)
 *
 * Every `attach*Recorder` call accepts an options bag:
 * `executor.attachScopeRecorder(rec, { delivery: 'deferred' })` takes the
 * recorder OUT of the engine's hot path — events are captured into one
 * bounded, totally-ordered queue and delivered at the next microtask
 * checkpoint ("one beat behind"). Omit `delivery` for the historical
 * synchronous call (byte-identical to previous releases). Accounting
 * surfaces on `snapshot.observerStats`; `executor.drainObservers()` settles
 * async listeners before shutdown. See `docs/guides/observers-deferred.md`.
 */
export type {
  AttachRecorderOptions,
  ObserverDelivery,
  ObserverDrainResult,
  ObserverStats,
} from './lib/runner/index.js';

/**
 * @category Observe — Delivery tier (RFC-001 deferred observers)
 *
 * `CapturePolicy` — how a deferred event's payload is materialized at
 * capture time (`'clone'` by default for attach options / `'summary'` / `'ref'`). `OverflowPolicy`
 * — what a saturated queue does (`'drop-oldest'` default / `'sample'` /
 * `'block'`). `DispatcherStats` / `ListenerStats` — the accounting shapes
 * embedded in `ObserverStats`. Types only — the observer-queue module
 * itself is internal; consumers use the attach options.
 */
export type { CapturePolicy, DispatcherStats, ListenerStats, OverflowPolicy } from './lib/observer-queue/index.js';

/** @category Observe — Combined (both data-flow and control-flow) */
export type { CombinedRecorder } from './lib/recorder/index.js';
/** @category Observe — Combined (both data-flow and control-flow) */
export {
  hasEmitRecorderMethods,
  hasFlowRecorderMethods,
  hasRecorderMethods,
  isFlowEvent,
} from './lib/recorder/index.js';

/**
 * @category Observe — Emit (user-authored structured events)
 *
 * Third observer channel (alongside `ScopeRecorder` and `FlowRecorder`). Consumer
 * code calls `scope.$emit(name, payload)` from inside a stage; every attached
 * `EmitRecorder.onEmit(event)` fires synchronously with stage-context
 * enrichment. Pass-through — no buffering, zero allocation when no recorder
 * is attached.
 */
export type { EmitEvent, EmitRecorder } from './lib/recorder/index.js';

// ============================================================================
// Observe — Flow (FlowRecorder, fires after stage execution)
// ============================================================================

/** @category Observe — Flow */
export type {
  FlowAttemptEvent,
  FlowBreakEvent,
  FlowDecisionEvent,
  FlowErrorEvent,
  FlowForkEvent,
  FlowLoopEvent,
  FlowNextEvent,
  FlowRecorder,
  FlowRunEvent,
  FlowRunFailedEvent,
  FlowSelectedEvent,
  FlowStageEvent,
  FlowStageRetryEvent,
  FlowSubflowEvent,
  FlowSubflowRegisteredEvent,
  FlowThrottledEvent,
  ResumeLink,
  TraversalContext,
} from './lib/engine/index.js';

/** @category Observe — Flow */
export type { CombinedNarrativeEntry } from './lib/engine/index.js';

/**
 * @category Observe — Flow
 *
 * `NarrativeFormatter` — pluggable formatter that converts event context
 * objects into the text lines of the narrative.
 */
export type { NarrativeFormatter } from './lib/engine/index.js';

/** @category Observe — Flow */
export { NarrativeFlowRecorder } from './lib/engine/index.js';

/** @category Observe — Flow */
export type { ManifestAttemptRow, ManifestEntry } from './lib/engine/index.js';

/** @category Observe — Flow */
export { ManifestFlowRecorder } from './lib/engine/index.js';

/** @category Observe — Flow */
export { AdaptiveNarrativeFlowRecorder } from './lib/engine/index.js';

/** @category Observe — Flow */
export { MilestoneNarrativeFlowRecorder } from './lib/engine/index.js';

/** @category Observe — Flow */
export { ProgressiveNarrativeFlowRecorder } from './lib/engine/index.js';

/** @category Observe — Flow */
export { RLENarrativeFlowRecorder } from './lib/engine/index.js';

/** @category Observe — Flow */
export { SeparateNarrativeFlowRecorder } from './lib/engine/index.js';

/** @category Observe — Flow */
export { SilentNarrativeFlowRecorder } from './lib/engine/index.js';

/** @category Observe — Flow */
export { WindowedNarrativeFlowRecorder } from './lib/engine/index.js';

// ============================================================================
// Self-Describing — .contract(), toOpenAPI(), toMCPTool()
// ============================================================================

/** @category Self-Describing */
export type { JsonSchema } from './lib/contract/index.js';

// ============================================================================
// Snapshot & Composition — Subflow navigation and ComposableRunner
// ============================================================================

/** @category Snapshot & Composition */
export type { ComposableRunner } from './lib/runner/index.js';

/** @category Snapshot & Composition */
export type { RecorderSnapshot, RuntimeSnapshot, SubtreeSnapshot } from './lib/runner/index.js';

/** @category Snapshot & Composition */
export { getSubtreeSnapshot, listSubflowPaths } from './lib/runner/index.js';

// ============================================================================
// ScopeRecorder Composition — Bundle multiple recorders into domain presets
// ============================================================================

/** @category ScopeRecorder */
export { CompositeRecorder } from './lib/recorder/index.js';

// ============================================================================
// Pause/Resume — Serializable checkpoints for long-running or human-in-the-loop flows
// ============================================================================

/** @category Pause/Resume */
export type {
  AnsweredQuestion,
  FlowchartCheckpoint,
  PausableHandler,
  PausedExecution,
  PendingPause,
  RedactionMarks,
  SettledBranch,
  SettledFanOut,
} from './lib/pause/index.js';

/**
 * @category Pause/Resume
 *
 * `interrupt(scope, { reason, expects?, id? })` — stop mid-stage to ask a question,
 * and get the answer back at the same call site when the run resumes. Resume
 * re-enters the stage from its TOP (stages are atomic), so keep the half
 * before the call idempotent.
 */
export type { InterruptPayload } from './lib/pause/index.js';

/** @category Pause/Resume */
export { interrupt } from './lib/pause/index.js';

/**
 * @category Pause/Resume
 *
 * `refuseAnswer(scope, error)` — a resumed step does not accept its answer. `resume()` rejects with `error` wherever the
 * step is, and the same checkpoint can be answered again.
 */
export { refuseAnswer } from './lib/scope/refuseAnswer.js';

/** @category ScopeRecorder */
export type { CompositeSnapshot } from './lib/recorder/index.js';

// ============================================================================
// Configuration — Types passed to FlowChartExecutor and run()
// ============================================================================

/** @category Configuration */
export type { ExecutionEnv, ExecutorResult, PausedResult, RunOptions, SnapshotOptions } from './lib/engine/index.js';

/** @category Configuration */
export type { ScopeFactory } from './lib/engine/index.js';

/**
 * @category Configuration
 *
 * Read-tracking policy for `StageSnapshot.stageReads` (#14):
 * `'full'` (default — a clone of each value a stage reads, taken once for each
 * object a key holds, and at every read of a key the stage itself has written) /
 * `'summary'` (a cheap `ReadSummaryMarker` in its place) / `'off'` (no tracking,
 * no clone). Pass as `new FlowChartExecutor(chart, { readTracking })`
 * or call `executor.setReadTracking(mode)` before `run()`.
 */
export type { ReadSummaryMarker, ReadTrackingMode } from './lib/memory/index.js';

/** @category Snapshot & Composition */
export { readKeysOf } from './lib/memory/stageReadKeys.js';

/**
 * @category Configuration
 *
 * Write-tracking policy for `StageSnapshot.stageWrites` (#13c-A) — the
 * sibling of `ReadTrackingMode`; both alias the shared `RetentionPolicy`
 * family from `lib/capture`. `'full'` (default — per-write value clone,
 * historical behavior) / `'summary'` (cheap `WriteSummaryMarker` per write)
 * / `'off'` (no tracking; `stageWrites` absent and the `onCommit` mutations
 * payload is empty — writes themselves still commit, and the commit log is
 * unaffected). Pass as `new FlowChartExecutor(chart, { writeTracking })` or
 * call `executor.setWriteTracking(mode)` before `run()`.
 */
export type { RetentionPolicy, WriteSummaryMarker, WriteTrackingMode } from './lib/memory/index.js';

// ============================================================================
// Contract & Validation
// ============================================================================

/** @category Contract & Validation */
export type { SchemaKind, ValidationIssue, ValidationResult } from './lib/schema/index.js';

/** @category Contract & Validation */
export { detectSchema, isValidatable, isZod } from './lib/schema/index.js';

/** @category Contract & Validation */
export { InputValidationError, validateAgainstSchema, validateOrThrow } from './lib/schema/index.js';

// ============================================================================
// Error Utilities
// ============================================================================

/** @category Error Utilities */
export type { StructuredErrorInfo } from './lib/engine/index.js';

/** @category Error Utilities */
export { extractErrorInfo, formatErrorInfo } from './lib/engine/index.js';

// ============================================================================
// Dev Tools — Mode flags and Zod scope utilities
// ============================================================================

/**
 * @category Dev Tools
 *
 * Global dev-mode flag. Call `enableDevMode()` at application startup to
 * turn on developer-only diagnostics across the library — circular-reference
 * detection in scope writes, warnings when a recorder has no observer
 * methods, suspicious-predicate warnings in decide/select, structural
 * checks in `getSubtreeSnapshot`, and any future dev-only diagnostic.
 *
 * Production leaves it OFF by default (zero overhead). See the JSDoc on
 * `enableDevMode` for the full list and usage example.
 */
export { enableDevMode } from './lib/capture/enableDevMode.js';
export { disableDevMode, isDevMode } from './lib/devMode.js';

// `defineScopeFromZod` and the other zod-based scope helpers moved to the opt-in
// `footprintjs/zod` entry — keeping zod out of the core load path (it is an
// optional peer). Import them from 'footprintjs/zod'.
export { effectOf, idempotencyKeyProblem, MAX_IDEMPOTENCY_KEY_LENGTH } from './lib/attempt/index.js';
export type { RetryLoopCall, RetryLoopDecision, RetryLoopIdentity } from './lib/attempt/retryLoopTypes.js';
export type { RetryLoopContext, RetryLoopOptions, RetryLoopState } from './lib/builder/retryLoop.js';
export type { NativeCaptureClosure } from './lib/capture/nativeClosure/format.js';
export type {
  CaptureChannelStatus,
  CaptureLimitation,
  NativeCaptureNote,
  RecorderCaptureAcknowledgement,
} from './lib/capture/nativeCoverage.js';
export type { NativeCaptureExtent, NativeCaptureExtentLimitation } from './lib/capture/nativeExtent/format.js';
export type {
  EngineReadSources,
  NativeCaptureObservation,
  NativeReadCaptureNote,
  SourceLimitation,
} from './lib/capture/readSources.js';
export type {
  SourceExecutionOwnership,
  SourceOwnershipGap,
  SourceOwnershipWitness,
} from './lib/capture/sourceOwnershipFormat.js';
export type { NativeClosedCaptureRecord, NativeClosedCaptureResult } from './lib/runner/nativeClosure/record.js';
// A run's record as JSON without the engine's recursion limit (9.26.0): the
// same bytes JSON.stringify emits, for a deep `next` chain it cannot encode.
export { stringifySnapshot } from './lib/runner/stringifySnapshot.js';

/** Captured parent-runtime identity for native input/output mapper callbacks. */
export type { NativeComponentEntry, NativeMappingBinding } from './lib/memory/RunFrame.js';
