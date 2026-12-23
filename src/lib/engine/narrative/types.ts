/**
 * IControlFlowNarrative — Public flow-observation strategy contract; no live producer binding.
 *
 * Captures FLOW events during traversal: decisions, forks, loops, subflows.
 * DATA events (reads, writes) arrive on the ScopeRecorder channel; `CombinedNarrativeRecorder` merges both.
 *
 * @module
 */
import type { AttemptRecord, RunCorrelation } from '../../attempt/types.js';
import type { DecisionEvidence, SelectionEvidence } from '../../decide/types.js';
import type { StructuredErrorInfo } from '../../errors/errorInfo.js';
import type { TerminalFailureContext } from '../../errors/terminalFailure.js';
import type { DecisionFallback } from '../../recorder/decisionFallback.js';
import type { FlowDecisionEvent } from './decisionEvent.js';

/**
 * The kind of stage that completed. Lets consumers route uniform
 * "did this stage execute" handling without a side-table lookup into
 * the chart spec. Required on every `onStageExecuted` event since
 * proposal #003 unified the event to fire for ALL stage kinds.
 */
export type StageType = 'linear' | 'decider' | 'fork' | 'selector' | 'subflow-mount';

export interface IControlFlowNarrative {
  /**
   * Called when a stage completes its main work. Fires for ALL stage
   * kinds (`'linear'`, `'decider'`, `'fork'`, `'selector'`, `'subflow-mount'`)
   * AFTER the corresponding specialized event (`onDecision`, `onFork`,
   * `onSelected`, `onSubflowEntry`). For linear stages, fires after
   * the stage function returns.
   *
   * Consumers tracking "did this stage run?" use this event uniformly
   * and switch on `stageType` for kind-specific work.
   */
  onStageExecuted(
    stageName: string,
    description: string | undefined,
    traversalContext: TraversalContext | undefined,
    stageType: StageType,
  ): void;

  /** Called on linear continuation from one stage to the next. */
  onNext(fromStage: string, toStage: string, description?: string, traversalContext?: TraversalContext): void;

  /** Called when a decider selects a branch. Most valuable for LLM context. */
  onDecision(
    deciderName: string,
    chosenBranch: string,
    rationale?: string,
    deciderDescription?: string,
    traversalContext?: TraversalContext,
    evidence?: DecisionEvidence,
    fallback?: DecisionFallback,
  ): void;

  /** Called when a fork executes all children in parallel. */
  onFork(parentStage: string, childNames: string[], traversalContext?: TraversalContext): void;

  /** Called when a selector picks a subset of children. */
  onSelected(
    parentStage: string,
    selectedNames: string[],
    totalCount: number,
    traversalContext?: TraversalContext,
    evidence?: SelectionEvidence,
  ): void;

  /** Called when entering a subflow (nested context boundary). */
  onSubflowEntry(
    subflowName: string,
    subflowId?: string,
    description?: string,
    traversalContext?: TraversalContext,
    mappedInput?: Record<string, unknown>,
  ): void;

  /** Called when exiting a subflow. */
  onSubflowExit(
    subflowName: string,
    subflowId?: string,
    traversalContext?: TraversalContext,
    outputState?: Record<string, unknown>,
  ): void;

  /** Called when a dynamic subflow is registered during traversal. */
  onSubflowRegistered(subflowId: string, name: string, description?: string, specStructure?: unknown): void;

  /** Called on loop iteration (back-edge traversal). */
  onLoop(targetStage: string, iteration: number, description?: string, traversalContext?: TraversalContext): void;

  /**
   * Called when a stage triggers break (early termination).
   *
   * @param reason - Optional string passed to `scope.$break(reason)`.
   * @param propagatedFromSubflow - When set, this break was raised on the
   *   parent because an inner subflow (this id) broke with `propagateBreak`
   *   enabled. Used by recorders to distinguish originating vs propagated
   *   breaks and render them accordingly.
   */
  onBreak(
    stageName: string,
    traversalContext?: TraversalContext,
    reason?: string,
    propagatedFromSubflow?: string,
  ): void;

  /**
   * Called when a stage throws an error, with its SERVED form: for a stage's own failure that is
   * `RedactionRule.retainStageError` (the diagnostic policy applied once), elsewhere `extractErrorInfo`.
   * `caughtInto` is the state key the step keeps it under, when the run goes on (`catchError`).
   */
  onError(
    stageName: string,
    errorMessage: string,
    structuredError: StructuredErrorInfo,
    traversalContext?: TraversalContext,
    caughtInto?: string,
  ): void;

  /**
   * Called at the END of every attempt (10.1) — every outcome, with the
   * attempt's {@link AttemptRecord} (timing, outcome, category, the
   * retry-or-stop decision): a stage's own (`record.kind === 'stage'`, under a
   * retry policy, a `timeoutMs` or a run deadline), and the calls it makes
   * (`'call'`, `scope.$call`) and outside attempts it reports (`'observed'`)
   * during the stage (P2). A stage attempt fires before `onStageRetry` when it
   * is retried, and before `onError` / `onStageExecuted` for the last.
   * `structuredError` is the attempt's served error (`raw` included unless the
   * policy masked it; never for an observed attempt); absent for a success or
   * a pause.
   *
   * Event arithmetic: one per attempt — for a stage, the number of attempts it
   * made plus one per call or observed attempt (filter on `record.kind`).
   */
  onAttempt(
    stageName: string,
    stageId: string,
    record: AttemptRecord,
    structuredError: StructuredErrorInfo | undefined,
    traversalContext?: TraversalContext,
  ): void;

  /**
   * Called when an attempt at a stage with a declared `retry` policy failed
   * AND another attempt will run. Fires after that attempt's `onAttempt`,
   * after its staged writes are discarded and BEFORE the backoff wait, so a
   * live monitor learns "retrying in 500 ms" when the decision is made, not
   * after the wait.
   *
   * Event arithmetic: an exhausted policy fires `attempts - 1` of these and
   * then one `onError`; a `retryOn` that declines fires ZERO of these and one
   * `onError`. The final attempt never fires this event.
   */
  onStageRetry(
    stageName: string,
    stageId: string,
    attempt: number,
    maxAttempts: number,
    delayMs: number,
    structuredError: StructuredErrorInfo,
    traversalContext?: TraversalContext,
  ): void;

  /**
   * Called when a fork child failed and the run's `throttlingErrorChecker`
   * classified its error as throttling (9.39.0). The child's failure takes
   * its ordinary path too; this only names it as throttling.
   */
  onThrottled?(
    stageName: string,
    stageId: string,
    structuredError: StructuredErrorInfo,
    traversalContext?: TraversalContext,
  ): void;

  /** Called when a pausable stage pauses execution. */
  onPause(
    stageName: string,
    stageId: string,
    pauseData: unknown,
    subflowPath: readonly string[],
    traversalContext?: TraversalContext,
  ): void;

  /** Called when a paused stage is resumed. */
  onResume(stageName: string, stageId: string, hasInput: boolean, traversalContext?: TraversalContext): void;

  /**
   * Called once per top-level `executor.run()`, BEFORE the first stage executes.
   * `input` is the retained form of `run({input})` after schema validation;
   * the run's key/path redaction applies before dispatch. See {@link FlowRunEvent}.
   * Subflow-traversers do NOT fire this event — they fire `onSubflowEntry`.
   */
  onRunStart(input: unknown, traversalContext?: TraversalContext): void;

  /**
   * Called once per top-level `executor.run()`, AFTER the last stage commits.
   * `output` is the retained form of the chart's return. NOT fired on pause (the run
   * didn't end; it suspended) or on uncaught error. Subflow-traversers do
   * NOT fire this event — they fire `onSubflowExit`.
   */
  onRunEnd(output: unknown, traversalContext?: TraversalContext): void;

  /**
   * Called once per top-level `executor.run()` when traversal throws a
   * NON-pause error, BEFORE the exception propagates to `run()`'s caller.
   *
   * This is the TERMINAL counterpart to `onRunEnd` — it closes the run
   * boundary symmetrically so every `onRunStart` is followed by exactly
   * one of `onRunEnd` (clean) or `onRunFailed` (error). Without it, a
   * live monitor sees `onRunStart` then silence on a failed run and can't
   * tell "still running" from "crashed."
   *
   * Errors STILL throw — this is the observable terminal signal, not a
   * recovery mechanism (no routing, no error-subflow). Pause is NOT an
   * error, so it does not fire this. Subflow-traversers do NOT fire it;
   * their errors propagate to the parent and surface at the top level.
   */
  onRunFailed(error: StructuredErrorInfo, traversalContext?: TraversalContext, failure?: TerminalFailureContext): void;

  /** Returns accumulated narrative sentences in execution order. */
  getSentences(): string[];
}

// ============================================================================
// TraversalContext — read-only execution context from the traverser.
// ============================================================================

/**
 * Traversal context attached to every FlowRecorder event.
 * Created by the traverser during DFS, passed to recorders as read-only data.
 * Enables recorders to build trees, group by subflow, and correlate events
 * without maintaining their own stacks or post-processing.
 *
 * Like OpenTelemetry's span context: stageId + parentStageId form a tree.
 */
export interface TraversalContext {
  /**
   * Per-`executor.run()` identifier. Generated once at the start of every
   * `run()` (and again on `resume()`); shared by every event of that run;
   * differs across consecutive runs of the same executor.
   *
   * Format: `${Date.now()}-${counter}` — sortable lexicographically (==
   * chronologically for runs > 1ms apart). Process-local — for cross-
   * process correlation use `getEnv().traceId` (consumer-supplied).
   *
   * Recorders that accumulate state across runs (fork bookkeeping,
   * sibling-handoff state, etc.) detect "new run" via
   * `event.traversalContext.runId !== this.lastRunId` and reset
   * transient bookkeeping. Recorders that don't care about scoping
   * ignore the field.
   */
  readonly runId: string;
  /** Stable stage identifier from the builder (matches spec node id). */
  readonly stageId: string;
  /** Unique per-execution-step identifier. Format: [subflowPath/]stageId#executionIndex.
   *  Counter resets per executor — combine with `runId` for globally unique step keys. */
  readonly runtimeStageId: string;
  /** Human-readable stage name. */
  readonly stageName: string;
  /** Parent stage ID — walk up to reconstruct the tree. Undefined at root. */
  readonly parentStageId?: string;
  /**
   * The parent EXECUTION step's runtimeStageId — the runtime twin of
   * `parentStageId` (RFC-003 D1). Walk up to reconstruct the runtime
   * ancestor chain; loop re-entries stay unambiguous because runtime ids
   * (`stageId#executionIndex`) differ per iteration even when stage ids
   * repeat. Crosses subflow boundaries: the first stage inside a subflow
   * points at the MOUNT stage's runtimeStageId in the parent traverser.
   * Undefined only at the first stage of the top-level chart.
   */
  readonly parentRuntimeStageId?: string;
  /** Subflow ID when inside a subflow. Undefined at root level. */
  readonly subflowId?: string;
  /** Full subflow path for nested subflows (e.g., "sf-outer/sf-inner"). */
  readonly subflowPath?: string;
  /**
   * Subflow nesting depth of the stage's ADDRESS: how many subflow segments its
   * `runtimeStageId` carries (0 = top level, 1 = inside a subflow or a
   * `parallelForEach` branch, 2 = a subflow inside that, …). One meaning on
   * every stamp — stage events, the run-boundary root (0) and `onResume`
   * (9.37.0; until 9.36.0 stage events stamped the parent-chain length of the
   * stage's context instead).
   */
  readonly depth: number;
  /**
   * How many times this stage has executed BEFORE in this run — the loop
   * iteration count when a node is revisited (e.g. via `loopTo`). Absent on the
   * first execution; `1` on the first loop-back, `2` on the next, … (i.e.
   * `visitCount - 1`). Run-scoped (resets each `run()`/`resume()`) and monotonic
   * across subflow re-mounts. Populated for every stage kind. Mirrors the
   * narrative recorder's "pass N" count.
   */
  readonly loopIteration?: number;
  /** Fork branch ID when inside a parallel or decider branch. */
  readonly forkBranch?: string;
  /**
   * On the `onResume` event only (9.37.0): the PAUSED execution this resumed
   * run continues — a link in the OpenTelemetry sense, not a parent. A resume
   * is a new `runId`, so the paused `(runId, runtimeStageId)` cannot be a
   * parent of anything in it; it is named here instead. Absent when the
   * checkpoint predates 9.37.0 (it did not record the paused execution).
   */
  readonly resumedFrom?: ResumeLink;
  /**
   * The run's correlation (10.1) — `env.traceparent`, or `env.traceId` + `env.operationId`, resolved once per
   * leg. The SAME frozen object, by reference, on every stamp of the leg (subflows included) and on
   * `getSnapshot().correlation`. Absent — no key — when the env gives none.
   */
  readonly correlation?: RunCorrelation;
}

/**
 * The paused execution a resume continues — `TraversalContext.resumedFrom`.
 * Both ids are the PAUSED run's: `runId` is that run's, `runtimeStageId` the
 * execution of the stage that paused (as its `onPause` event stamped it).
 */
export interface ResumeLink {
  readonly runId: string;
  readonly runtimeStageId: string;
}

// ============================================================================
// FlowRecorder — Pluggable observer for control flow events.
// ============================================================================

/** Event passed to FlowRecorder.onStageExecuted. */
export interface FlowStageEvent {
  stageName: string;
  description?: string;
  /** Traversal context from the engine — read-only, set by traverser. */
  traversalContext?: TraversalContext;
  /**
   * Which kind of stage completed. The engine fires `onStageExecuted`
   * uniformly for every stage kind (proposal #003); consumers route by
   * `stageType` without a chart-spec lookup.
   */
  stageType: StageType;
}

/** Event passed to FlowRecorder.onNext. */
export interface FlowNextEvent {
  from: string;
  to: string;
  description?: string;
  traversalContext?: TraversalContext;
}

export type { FlowDecisionEvent } from './decisionEvent.js';

/** Event passed to FlowRecorder.onFork. */
export interface FlowForkEvent {
  parent: string;
  children: string[];
  traversalContext?: TraversalContext;
}

/** Event passed to FlowRecorder.onSelected. */
export interface FlowSelectedEvent {
  parent: string;
  selected: string[];
  total: number;
  traversalContext?: TraversalContext;
  /** Structured selection evidence from select() helper. */
  evidence?: SelectionEvidence;
}

/** Event passed to FlowRecorder.onSubflow. */
export interface FlowSubflowEvent {
  name: string;
  /** Subflow identifier — use this to look up the full spec via the manifest. */
  subflowId?: string;
  /** Build-time description of what this subflow does. */
  description?: string;
  traversalContext?: TraversalContext;
  /** Mapped input values sent INTO the subflow (from inputMapper/inputKeys). Present on entry events. */
  mappedInput?: Record<string, unknown>;
  /** Subflow shared state at exit. Present on exit events. */
  outputState?: Record<string, unknown>;
}

/** Event passed to FlowRecorder.onSubflowRegistered (dynamic subflow attachment). */
export interface FlowSubflowRegisteredEvent {
  /** Subflow identifier. */
  subflowId: string;
  /** Human-readable name. */
  name: string;
  /** Build-time description. */
  description?: string;
  /** Full spec structure (when available from buildTimeStructure). */
  specStructure?: unknown;
  traversalContext?: TraversalContext;
}

/** Event passed to FlowRecorder.onLoop. */
export interface FlowLoopEvent {
  target: string;
  iteration: number;
  description?: string;
  traversalContext?: TraversalContext;
}

/** Event passed to FlowRecorder.onBreak. */
export interface FlowBreakEvent {
  stageName: string;
  traversalContext?: TraversalContext;
  /**
   * Optional free-form reason supplied by `scope.$break(reason)`. Absent
   * when the stage invoked `$break()` without an argument. Propagates when
   * a subflow is mounted with `propagateBreak: true` — the outer break
   * event carries the inner break's reason too. Under a redaction policy it
   * is the placeholder when the stage read a selected value, its args hold a
   * selected key, or `logs.breakReason` is selected by name.
   */
  reason?: string;
  /**
   * When true, this break event was raised on the PARENT because an inner
   * subflow's break propagated up (via `SubflowMountOptions.propagateBreak`).
   * The originating inner break fires its own `onBreak` event separately
   * — this flag lets recorders distinguish the two.
   */
  propagatedFromSubflow?: string;
}

/** Event passed to FlowRecorder.onError. */
export interface FlowErrorEvent {
  stageName: string;
  message: string;
  /** Structured error details — preserves field-level issues, error codes, etc. */
  structuredError: StructuredErrorInfo;
  /**
   * The state key the step keeps this error under (`catchError`). Present: the run goes on. Absent: this failure goes
   * up, and ends the run unless a mount above keeps it or a best-effort fan-out goes on without the branch.
   */
  caughtInto?: string;
  traversalContext?: TraversalContext;
  /**
   * Explicit channel discriminant — `'flow'` on every engine-dispatched
   * event. `isFlowEvent()` checks it first (backlog B3); optional so
   * consumer-fabricated events (tests, replays) remain type-valid and fall
   * back to the legacy pipelineId-absence heuristic.
   */
  channel?: 'flow';
}

/**
 * Event passed to FlowRecorder.onThrottled — a fork child failed and the
 * executor's `throttlingErrorChecker` said its error is throttling (9.39.0).
 *
 * WHY an event: the checker used to write `monitor.isThrottled` into the
 * child's frame AFTER the child's last commit, so the flag landed nowhere —
 * not in state, not in the log. Throttling is telemetry, so it travels the
 * way telemetry does: as an event a recorder can count, alert on, or back off
 * from. The child's failure still takes its ordinary path (the fan-out
 * records it as `{ isError: true }`); this event only classifies it.
 */
export interface FlowThrottledEvent {
  /** The fork child whose error was classified as throttling. */
  stageName: string;
  /** Stable stage identifier of that child (matches spec node id). */
  stageId: string;
  /** Human-readable message of the child's error. */
  message: string;
  /** Structured details of the child's error. */
  structuredError: StructuredErrorInfo;
  /** The FORK's stamp — the fan-out is where the classification is made. */
  traversalContext?: TraversalContext;
  /** Explicit channel discriminant — see {@link FlowErrorEvent.channel}. */
  channel?: 'flow';
}

/**
 * Event passed to FlowRecorder.onAttempt — one attempt, at its end (10.1): a
 * stage's own under its retry policy, a `timeoutMs` or a run deadline
 * (`record.kind === 'stage'`), or — during the stage — a call it made
 * (`'call'`, `scope.$call`) or an outside attempt it reported (`'observed'`,
 * P2). `stageName` / `stageId` / `traversalContext` are the stage's in every
 * case; filter on `record.kind` to count one kind.
 *
 * WHY this event exists: `onStageRetry` says "attempt N failed, retrying" and
 * nothing else — not how long a try took, not why the series stopped, and
 * nothing at all when `retryOn` declined. Every attempt is an
 * {@link AttemptRecord} instead, whatever its outcome, with the decision that
 * followed it in the shape `decide()` records — the same records the stage's
 * execution-tree node keeps (`StageSnapshot.attempts`).
 *
 * Fires once per attempt, before `onStageRetry` (when the attempt is retried)
 * and before `onError` / `onStageExecuted` (for the last). The record is
 * frozen and survives `structuredClone`; `structuredError` is the served error
 * with `raw`, as on {@link FlowStageRetryEvent} — except for an observed
 * attempt, whose error the library never threw (`raw` is undefined).
 */
export interface FlowAttemptEvent {
  stageName: string;
  /** Stable stage identifier from the builder (matches spec node id). */
  stageId: string;
  /** The attempt: timing, outcome, category, decision, and the served error without `raw`. */
  record: AttemptRecord;
  /** The attempt's served error with `raw` — absent for a success or a pause. */
  structuredError?: StructuredErrorInfo;
  traversalContext?: TraversalContext;
  /** Explicit channel discriminant — see {@link FlowErrorEvent.channel}. */
  channel?: 'flow';
}

/**
 * Event passed to FlowRecorder.onStageRetry — one failed attempt at a stage
 * that carries a declared {@link import('../types.js').RetryPolicy}, and which
 * WILL be attempted again.
 *
 * WHY this event exists: a retry hand-rolled inside a stage function leaves no
 * mark on the trace at all. This event is what makes a declared retry part of
 * the record — which attempt failed, why, how long the engine waited, and how
 * many attempts the policy allows.
 *
 * Fires only for attempts followed by another attempt. The final failure takes
 * the ordinary error path (`onError`), so the two never double-report the same
 * failure: an exhausted `attempts: 3` policy emits 2 retry events + 1 error
 * event; a `retryOn` that declines emits 0 retry events + 1 error event. Each
 * attempt — retried or not — also fires {@link FlowAttemptEvent} first (10.1),
 * which is where a declined stop is recorded (`reason: 'declined'`).
 */
export interface FlowStageRetryEvent {
  stageName: string;
  /** Stable stage identifier from the builder (matches spec node id). */
  stageId: string;
  /** Which attempt just FAILED, 1-based. */
  attempt: number;
  /** Total attempts the policy allows, including the first. */
  maxAttempts: number;
  /** Milliseconds the engine will wait before the next attempt. `0` = immediate. */
  delayMs: number;
  /** Human-readable message — the same string `onError` would carry. */
  message: string;
  /** Structured details of the error that ended this attempt. */
  structuredError: StructuredErrorInfo;
  traversalContext?: TraversalContext;
  /** Explicit channel discriminant — see {@link FlowErrorEvent.channel}. */
  channel?: 'flow';
}

/** Event passed to FlowRecorder.onPause. */
export interface FlowPauseEvent {
  stageName: string;
  stageId: string;
  /** Data from the pause signal (question, reason, metadata). */
  pauseData?: unknown;
  /** Path through subflows to the paused stage. Empty at root level. */
  subflowPath: readonly string[];
  traversalContext?: TraversalContext;
  /** Explicit channel discriminant — see {@link FlowErrorEvent.channel}. */
  channel?: 'flow';
}

/** Event passed to FlowRecorder.onResume. */
export interface FlowResumeEvent {
  stageName: string;
  stageId: string;
  /** Whether resume input was provided. */
  hasInput: boolean;
  traversalContext?: TraversalContext;
  /** Explicit channel discriminant — see {@link FlowErrorEvent.channel}. */
  channel?: 'flow';
}

/**
 * Event passed to FlowRecorder.onRunStart / onRunEnd.
 *
 * Brackets the top-level `executor.run()` call. Subflows have their own
 * pair (`onSubflowEntry` / `onSubflowExit`); the run pair is the OUTERMOST
 * boundary, so consumers building "every step has an in/out" views can
 * close the chain at the top level.
 *
 *   - `onRunStart` payload → the input passed to `run({input})`
 *   - `onRunEnd`   payload → the chart's return value
 *
 * Both are retained at runtime before dispatch/deferred capture using the
 * run's RedactionRule (`retainBoundary`): own string keys at every depth (by
 * name or dotted path) and explicit nested fields. Scalars pass through; fork
 * child-ID envelopes need explicit paths such as fields: { childId: ['result.secret'] }.
 * Values are not scanned. Live execution inputs and return values stay unchanged.
 */
export interface FlowRunEvent {
  /** Retained input after validation (`onRunStart`) or retained chart return
   *  (`onRunEnd`), under the key/path contract above. Undefined if neither. */
  payload?: unknown;
  traversalContext?: TraversalContext;
}

/**
 * Event passed to FlowRecorder.onRunFailed — the TERMINAL failure boundary
 * for a top-level run. Mirror of `onRunEnd` for the error path: it fires
 * once, during traversal, when the run throws a non-pause error, before
 * the exception propagates. Carries the structured error (field-level
 * issues, codes) rather than a flattened string.
 */
export interface FlowRunFailedEvent {
  /** Structured details of the error that terminated the run. */
  structuredError: StructuredErrorInfo;
  traversalContext?: TraversalContext;
  /** Native terminal ownership, independent of served error details. Absent on legacy manually emitted events. */
  readonly failure?: TerminalFailureContext;
}

/**
 * FlowRecorder — Pluggable observer for control flow events.
 *
 * Mirrors the scope-level ScopeRecorder pattern for the engine layer.
 * All methods are optional — implement only the hooks you need.
 * Recorders are invoked synchronously in attachment order.
 * If a recorder throws, the error is caught and swallowed; execution continues.
 *
 * @example
 * ```typescript
 * const metricsRecorder: FlowRecorder = {
 *   id: 'metrics',
 *   onLoop: (event) => recordMetric('loop.iteration', event.iteration),
 *   onDecision: (event) => recordMetric('decision', event.chosen),
 * };
 * executor.attachFlowRecorder(metricsRecorder);
 * ```
 */
export interface FlowRecorder {
  readonly id: string;
  onStageExecuted?(event: FlowStageEvent): void;
  onNext?(event: FlowNextEvent): void;
  onDecision?(event: FlowDecisionEvent): void;
  onFork?(event: FlowForkEvent): void;
  onSelected?(event: FlowSelectedEvent): void;
  onSubflowEntry?(event: FlowSubflowEvent): void;
  onSubflowExit?(event: FlowSubflowEvent): void;
  /** Called when a dynamic subflow is registered during traversal. */
  onSubflowRegistered?(event: FlowSubflowRegisteredEvent): void;
  onLoop?(event: FlowLoopEvent): void;
  onBreak?(event: FlowBreakEvent): void;
  /**
   * Called when a step fails.
   *
   * @param event - The step, and its error.
   */
  onError?(event: FlowErrorEvent): void;
  /**
   * Called after every try, with what happened and what comes next. A step has tries when it has a `retry()` or a time
   * limit, or makes a `$call()`.
   *
   * Called at the end of EVERY attempt — a stage's own, and the calls and
   * observed attempts it makes during the stage (filter on `record.kind`) —
   * with its record and the decision that followed (10.1). See
   * {@link FlowAttemptEvent}.
   *
   * @param event - The try, and the decision after it.
   */
  onAttempt?(event: FlowAttemptEvent): void;
  /**
   * Called once per failed attempt that WILL be retried, for stages carrying a
   * declared `retry` policy. The final failure arrives via `onError` instead,
   * so a stage never reports the same failure twice. See
   * {@link FlowStageRetryEvent} for the exact event arithmetic.
   */
  onStageRetry?(event: FlowStageRetryEvent): void;
  /**
   * Called when a fork child's error is classified as throttling by the
   * executor's `throttlingErrorChecker` — see {@link FlowThrottledEvent}.
   */
  onThrottled?(event: FlowThrottledEvent): void;
  onPause?(event: FlowPauseEvent): void;
  onResume?(event: FlowResumeEvent): void;
  /**
   * Called once per top-level `executor.run()` BEFORE traversal begins.
   * Carries `event.payload = run({input})`. Subflow-traversers don't fire it.
   */
  onRunStart?(event: FlowRunEvent): void;
  /**
   * Called once per top-level `executor.run()` AFTER traversal completes
   * cleanly. Carries `event.payload = chart's return value`. NOT fired on
   * pause (the run didn't end) or uncaught error.
   */
  onRunEnd?(event: FlowRunEvent): void;
  /**
   * Called once per top-level `executor.run()` when the run throws a
   * non-pause error, BEFORE the exception propagates. The TERMINAL
   * counterpart to `onRunEnd` — lets a monitor close the run boundary on
   * failure instead of waiting forever. NOT fired on pause.
   */
  onRunFailed?(event: FlowRunFailedEvent): void;
  /** Called before each run to reset per-run state. Implement for stateful recorders. */
  clear?(): void;
  /** Optional: expose collected data for inclusion in snapshots. */
  toSnapshot?(): import('../../recorder/snapshot.js').RecorderBundle;
}
