/**
 * FlowChartExecutor — Public API for executing a compiled FlowChart.
 *
 * Wraps FlowchartTraverser. Build a chart with flowChart() and pass the result here:
 *
 *   const chart = flowChart('entry', entryFn).addFunction('process', processFn).build();
 *
 *   // No-options form (uses auto-detected TypedScope factory from the chart):
 *   const executor = new FlowChartExecutor(chart);
 *
 *   // Options-object form (preferred when you need to customize behavior):
 *   const executor = new FlowChartExecutor(chart, { scopeFactory: myFactory });
 *
 *   // 2-param form (accepts a ScopeFactory directly, for backward compatibility):
 *   const executor = new FlowChartExecutor(chart, myFactory);
 *
 *
 * The executor composes four modules, one job each (F9): `attach.ts` (who
 * observes a run), `resume.ts` (plan and announce a re-entry), `checkpoint.ts`
 * (the pause checkpoint), `snapshot.ts` (what `getSnapshot()` serves). What
 * stays here is the per-run state and the run lifecycle that threads it.
 *   const result = await executor.run({ input: data, env: { traceId: 'req-123' } });
 */
import type { CommitValuesMode, LogOutcome } from 'foottrace';
import { LOG_PLACEHOLDER } from 'foottrace/write';

import { admitRunEnv } from '../attempt/correlation.js';
import { isCancelled } from '../attempt/deadline.js';
import type { RunCorrelation } from '../attempt/types.js';
import { warnDeadlineUnderBudget } from '../budget/index.js';
import type { FlowChart } from '../builder/types.js';
import { bindSubflowCapture } from '../capture/subflowCapability.js';
import { detachAndForget as _detachAndForget, detachAndJoinLater as _detachAndJoinLater } from '../detach/spawn.js';
import { firstFrame } from '../engine/handlers/resumedBranch.js';
import type { CombinedNarrativeRecorderOptions } from '../engine/narrative/CombinedNarrativeRecorder.js';
import type { CombinedNarrativeEntry } from '../engine/narrative/narrativeTypes.js';
import type { ManifestEntry } from '../engine/narrative/recorders/ManifestFlowRecorder.js';
import type { FlowRecorder } from '../engine/narrative/types.js';
import { nativeChildExecutors } from '../engine/terminalDispositionPort.js';
import { FlowchartTraverser } from '../engine/traversal/FlowchartTraverser.js';
import {
  type ExecutorResult,
  type PausedResult,
  type RunOptions,
  type ScopeFactory,
  type SerializedPipelineStructure,
  type SnapshotOptions,
  type StageNode,
  type SubflowResult,
  defaultLogger,
} from '../engine/types.js';
import { type TerminalFailureContext, NativeFailureState } from '../errors/terminalFailure.js';
import type { ReadTrackingMode, WriteTrackingMode } from '../memory/frameTypes.js';
import { evidenceRedactionRule } from '../memory/redactionDisclosure.js';
import { runPolicy } from '../memory/runPolicy.js';
import { storedControlFor } from '../memory/storedControlLifecycle.js';
import type { FlowchartCheckpoint } from '../pause/types.js';
import { isPauseSignal } from '../pause/types.js';
import type { CombinedRecorder } from '../recorder/CombinedRecorder.js';
import { retireComponentControl, retireLegComponentObservations } from '../recorder/ComponentRunControl.js';
import type { EmitRecorder } from '../recorder/EmitRecorder.js';
import { reportFinalizationFailures } from '../recorder/FinalizationBook.js';
import type { RedactionPolicy, RedactionReport, ScopeRecorder } from '../scope/types.js';
import { RunObservers } from './attach.js';
import { type CaptureHistoryLease, persistCaptureHistory } from './captureHistory.js';
import { buildPauseCheckpoint } from './checkpoint.js';
import { type ArmedRun, armExecutorRun } from './deadline.js';
import type { AttachRecorderOptions, ObserverDrainResult } from './DeferredObserverTier.js';
import { type RuntimeSnapshot, ExecutionRuntime } from './ExecutionRuntime.js';
import { cutNativeCapture } from './nativeClosure/cut.js';
import { type NativeClosedCaptureResult, NO_CLOSED_CAPTURE } from './nativeClosure/record.js';
import { NativeClosureState } from './nativeClosure/state.js';
import { type NativeLegSettlement, nativeLegResult } from './nativeLegSettlement.js';
import { beginNativeRun, nativeRunFrame, readyNativeRun } from './nativeRunBinding.js';
import {
  type ExecutorArgs,
  type FlowChartExecutorOptions,
  type PreparedStoredControl,
  type TraverserOverrides,
  prepareExecutionChart,
  resolveExecutorArgs,
} from './options.js';
import { closingError, openingMeta } from './recordMetadata/index.js';
import { type RecordFlushResult, RunRecord } from './recordSink.js';
import { announceResume, planResume, seedCounters } from './resume.js';
import { continueRuntime, inspectChildResults } from './retainedChildEvidence.js';
import { autoFlushMs, disposeOnThrow } from './runCleanup/index.js';
import { generateRunId } from './runId.js';
import type { RunAdmission } from './RunLease.js';
import { RunLease } from './RunLease.js';
import type { ResumeOptions } from './RunLifecycle.js';
import { exposeLiveRuntime, servedSnapshot } from './snapshot.js';
import { validateInput } from './validateInput.js';

export class FlowChartExecutor<TOut = any, TScope = any> {
  private traverser: FlowchartTraverser<TOut, TScope>;
  /** Shared execution counter and per-stage visit counts (loopIteration) — shared BY
   *  REFERENCE with every traverser of the run; survive pause/resume, reset on run(). */
  private _executionCounter = { value: 0 };
  private _visitCounts = new Map<string, number>();
  /** Fresh per run() and per resume() — stamped on every TraversalContext (`runId.ts`). */
  private _currentRunId = '';
  /** Who observes the run — narrative, inline lists, deferred tier (`attach.ts`). */
  private readonly observers = new RunObservers();
  private redactionPolicy: RedactionPolicy | undefined;
  /** The run's ONE redaction rule (`memory/redaction.ts`), built fresh per leg. */
  private redactionRule = evidenceRedactionRule();
  private lastCheckpoint: FlowchartCheckpoint | undefined;
  private storedControl?: PreparedStoredControl<TOut, TScope>;
  /**
   * `true` once run() (or a resume) executed here. `resume()` branches on it:
   * true → reuse the runtime (execution tree, recorders, narrative accumulate);
   * false → seed a fresh runtime from `checkpoint.sharedState` (cross-executor
   * resume). See `test/lib/pause/cross-executor-resume.test.ts`.
   */
  private _hasRunBefore = false;
  /**
   * Re-entrancy guard: run()/resume() mutate per-run state (traverser, runId,
   * counters, checkpoint, recorders) — one executor = one in-flight execution.
   * See docs/guides/execution-model.md.
   */
  private readonly lease = new RunLease('FlowChartExecutor');
  private captureSignal?: AbortSignal;
  private captureHistoryLease?: CaptureHistoryLease;
  private failureState = new NativeFailureState();
  private declare nativeClosure?: NativeClosureState;

  /**
   * The opted-in immutable recorded native prefix. Ordinary snapshots remain live observations.
   * A closed failed prefix stays failed; channel coverage, outside work and semantic causes are separate.
   */
  getClosedCapture(): NativeClosedCaptureResult {
    return this.nativeClosure?.result ?? NO_CLOSED_CAPTURE;
  }

  /**
   * Tells you which step ended the run, and what kind of error it was.
   *
   * Safe native context for the latest rejected leg; undefined before, during, after success or pause.
   */
  getFailureContext(): TerminalFailureContext | undefined {
    return this.failureState.result;
  }

  private readonly flowChartArgs: ExecutorArgs<TOut, TScope>;
  /**
   * The crash-safe record of the current run (10.1, P6) — the sink every log of the run writes to, its
   * accounting and its failure mode. Fresh per `run()` and per fresh-executor resume; a same-executor resume keeps
   * it, as it keeps the root log. Absent without a `sink` option.
   */
  private record: RunRecord | undefined;

  /**
   * Makes a runner for a chart. It plugs in the recorders, and it keeps the record.
   *
   * Create a FlowChartExecutor.
   *
   * **Options object form** (preferred):
   * ```typescript
   * new FlowChartExecutor(chart, { scopeFactory, defaultValuesForContext })
   * ```
   *
   * **2-param form** (also supported):
   * ```typescript
   * new FlowChartExecutor(chart, scopeFactory)
   * ```
   *
   * @param flowChart - The chart, as `build()` gave it.
   * @param factoryOrOptions - A `ScopeFactory<TScope>` OR a `FlowChartExecutorOptions<TScope>` options object.
   */
  constructor(
    flowChart: FlowChart<TOut, TScope>,
    factoryOrOptions?: ScopeFactory<TScope> | FlowChartExecutorOptions<TScope>,
  ) {
    this.flowChartArgs = resolveExecutorArgs(flowChart, factoryOrOptions);
    this.traverser = this.createTraverser(this.flowChartArgs.flowChart.root);
    nativeChildExecutors.set(this, [flowChart, nativeChildMethods]);
  }

  private createTraverser(
    root: StageNode<TOut, TScope>,
    signal?: AbortSignal,
    readOnlyContextOverride?: unknown,
    env?: import('../engine/types.js').ExecutionEnv,
    maxDepth?: number,
    maxIterations?: number,
    overrides?: TraverserOverrides<TOut, TScope>,
  ): FlowchartTraverser<TOut, TScope> {
    const args = this.flowChartArgs;
    const fc = args.flowChart;
    const storedControl = overrides?.storedControl;
    const narrativeFlag = this.observers.startLeg(fc.enableNarrative ?? false, overrides?.preserveRecorders === true);

    this.redactionRule = evidenceRedactionRule(this.redactionPolicy);
    // A resume continues the paused run's redaction: a copy masked before the pause stays masked.
    if (overrides?.redactionMarks) this.redactionRule.restoreMarks(overrides.redactionMarks);
    // The record is served under this leg's rule — before the root log below opens (its base, its meta).
    overrides?.record?.link.useRule(this.redactionRule);
    // ONE factory: the base factory, then every scope modifier (recorders,
    // deferred tap, redaction) in a flat pass — see `RunObservers`.
    const scopeFactory = this.observers.composeScopeFactory(
      args.scopeFactory,
      this.redactionPolicy,
      this.redactionRule.markedKeys(),
      overrides?.correlation,
    );

    // The first stage this traversal runs: the resume's entry, else the chart root.
    const effectiveRoot = overrides?.resume?.start ?? root;
    const branch = overrides?.resume?.startBranch;
    const effectiveInitialContext = overrides?.initialContext ?? args.initialContext;

    // The run's policy (F5): the dials, the rule (installed even without a
    // policy — per-call `setValue(k, v, true)` marks live on it) and the mirror
    // flag (a redacted heap, kept only under a policy), ONE frozen object per
    // leg that every frame of the run holds by reference.
    const policy = bindSubflowCapture(
      runPolicy(args.dials, this.redactionRule, this.redactionPolicy !== undefined),
      args.subflowCapture,
    );

    let runtime: ExecutionRuntime;
    if (overrides?.existingRuntime) {
      runtime = continueRuntime(
        overrides.existingRuntime,
        this.traverser.getSubflowResults(),
        effectiveRoot,
        policy,
        this._currentRunId,
        branch,
      );
    } else {
      const record = overrides?.record;
      runtime = new ExecutionRuntime(
        effectiveRoot.name,
        effectiveRoot.id,
        args.defaultValuesForContext,
        effectiveInitialContext,
        policy,
        // A root log that writes to the sink opens at `[runId]` — the address the engine binds it to anyway.
        record && {
          sink: record.link.sink,
          address: { logRunId: this._currentRunId, drillPath: [] },
          collects: storedControl && { reads: 'off' },
          meta: record.meta,
        },
        this._currentRunId
          ? {
              runId: this._currentRunId,
              // This new heap/log owns only the resumed segment. The restored state is its base;
              // its earlier writer/occurrences are not in this log.
              ...(overrides?.resume && { historyOmitted: true }),
            }
          : undefined,
      );
      if (branch) runtime.rootStageContext = firstFrame(runtime, effectiveRoot, branch);
    }

    if (!overrides?.existingRuntime) storedControl?.attach(runtime);
    runtime.runFrame = nativeRunFrame(this);
    runtime.rootStageContext.failureState = this.failureState;
    if (args.captureClosure === true) runtime.rootStageContext.captureClosureTracking = true;
    try {
      const traverser = new FlowchartTraverser<TOut, TScope>({
        // Always the REAL chart; a resume only moves where the traversal STARTS, once.
        root,
        ...(overrides?.resume?.start && { entry: overrides.resume.start }),
        ...(overrides?.resume?.startPendingPauses && { pendingPauses: overrides.resume.startPendingPauses }),
        ...(overrides?.resume?.startBranchTables && { branchTables: overrides.resume.startBranchTables }),
        ...(branch && { branch }),
        ...(overrides?.resume && { resume: overrides.resume }),
        stageMap: storedControl?.stageMap ?? fc.stageMap,
        scopeFactory,
        executionRuntime: runtime,
        readOnlyContext: readOnlyContextOverride ?? args.readOnlyContext,
        throttlingErrorChecker: args.throttlingErrorChecker,
        streamHandlers: args.streamHandlers,
        scopeProtectionMode: args.scopeProtectionMode,
        subflows: fc.subflows,
        narrativeEnabled: narrativeFlag,
        buildTimeStructure: fc.buildTimeStructure,
        logger: fc.logger ?? defaultLogger,
        signal,
        executionEnv: env,
        flowRecorders: this.observers.flowRecordersList(),
        executionCounter: this._executionCounter,
        visitCounts: this._visitCounts,
        runId: this._currentRunId,
        ...(overrides?.correlation && { correlation: overrides.correlation }),
        ...(maxDepth !== undefined && { maxDepth }),
        ...(maxIterations !== undefined && { maxIterations }),
      });
      if ((args.captureCoverage || policy.readSources) && this._currentRunId) {
        runtime.beginCapture(this._currentRunId, args.captureExtent, args.explainCapture);
        if (overrides?.resume) runtime.captureExtent?.limit('resumed-segment');
      }
      return traverser;
    } catch (error) {
      // A refused leg whose root log already opened says so: its record is closed, never left looking crashed.
      if (overrides?.record && !overrides.existingRuntime) {
        runtime.closeRecord('failed', { runId: this._currentRunId, error: closingError(error, this.redactionRule) });
      }
      throw error;
    }
  }

  /**
   * Turns on the story of the run, without a recorder of your own. Call it before `run()`.
   *
   * @param options - How the story looks, as for `narrative()`.
   */
  enableNarrative(options?: CombinedNarrativeRecorderOptions): void {
    this.observers.enableNarrative(options);
  }

  /**
   * Says what must stay out of the notes. They get a placeholder, and the steps still read the real value.
   *
   * Set a declarative redaction policy that applies to all stages.
   * Must be called before run().
   */
  setRedactionPolicy(policy: RedactionPolicy): void {
    this.redactionPolicy = policy;
    this.redactionRule = evidenceRedactionRule(policy);
  }

  /** The `readTracking` dial (see {@link FlowChartExecutorOptions.readTracking}). Call before run(). */
  setReadTracking(mode: ReadTrackingMode): void {
    this.flowChartArgs.dials = { ...this.flowChartArgs.dials, readTracking: mode };
  }

  /** The `writeTracking` dial (see {@link FlowChartExecutorOptions.writeTracking}). Call before run(). */
  setWriteTracking(mode: WriteTrackingMode): void {
    this.flowChartArgs.dials = { ...this.flowChartArgs.dials, writeTracking: mode };
  }

  /** The `commitValues` dial (see {@link FlowChartExecutorOptions.commitValues}). Call before run(). */
  setCommitValues(mode: CommitValuesMode): void {
    this.flowChartArgs.dials = { ...this.flowChartArgs.dials, commitValues: mode };
  }

  /**
   * Lists the names that were hidden, and the fields and patterns that the policy asks for. It says nothing about
   * `$emit()`, `$log()` and the like.
   *
   * For the most recent run. Never includes actual values. `redactedKeys` are the state keys that the run marked;
   * `fieldRedactions` and `patterns` come from the policy, also when nothing matched them (a mapper can hand fields on).
   */
  getRedactionReport(): RedactionReport {
    return this.redactionRule.report();
  }

  // ─── Pause/Resume ───

  /**
   * Gives you the waiting run as one piece of data. Keep it until the answer comes.
   *
   * Returns the checkpoint from the most recent paused execution, or `undefined`
   * if the last run completed without pausing.
   *
   * JSON-serializable (store it in Redis, Postgres, localStorage…) and fully
   * DETACHED from engine state (`checkpoint.ts`): mutating or persisting it
   * cannot affect the executor, nor a later resume a checkpoint you stored.
   * LEAN: what `resume()` reads and the pause's own record — its size is the
   * state's (and the earlier answers' of a stage that asks more than once),
   * never the run's length. The run's history (execution tree,
   * commit log, subflow results) is {@link getSnapshot}'s.
   *
   * @example
   * ```typescript
   * const result = await executor.run({ input });
   * if (executor.isPaused()) {
   *   const checkpoint = executor.getCheckpoint()!;
   *   await redis.set(`session:${id}`, JSON.stringify(checkpoint));
   * }
   * ```
   */
  getCheckpoint(): FlowchartCheckpoint | undefined {
    return this.lastCheckpoint;
  }

  /**
   * Is the run waiting for an answer?
   *
   * Returns `true` if the most recent run() was paused (checkpoint available).
   */
  isPaused(): boolean {
    return this.lastCheckpoint !== undefined;
  }

  /**
   * Number of commits in the ROOT log now. O(1), no snapshot materialization.
   * Not an emitted event's source position: a deferred callback runs later
   * and a subflow owns another log. Use EmitEvent.sourcePosition for that.
   *
   * Returns 0 before any run. A fresh run resets the log; a same-executor
   * resume continues it. A fresh-executor resume starts a new local log.
   * Always equals `getSnapshot().commitLog.length` (the log is the
   * `EventLog`'s `executionHistory`; the snapshot serves a frozen copy).
   */
  getCommitCount(): number {
    const runtime = this.traverser.getRuntime() as InstanceType<typeof ExecutionRuntime> | undefined;
    return runtime?.executionHistory.length ?? 0;
  }

  /**
   * Goes on from the place where the run stopped.
   *
   * Resume a paused flowchart from a checkpoint.
   *
   * Restores the scope state, runs the paused stage's `resumeFn` with the input
   * (an `interrupt()` pause re-runs the stage with the answer), then continues
   * with whatever ran after that stage on the run — its `next`, or its
   * dispatcher's continuation, at every level of the pause path. Parallel
   * siblings that paused together (`checkpoint.pendingPauses`) are asked in
   * turn; the join runs after the last answer. See `ResumeEntry`.
   *
   * The checkpoint comes from `getCheckpoint()` or from storage. On the SAME
   * executor, narrative/recorder state accumulates across the pause; on a
   * FRESH executor it starts empty. A fresh `runId` either way.
   *
   * @param checkpoint - The waiting run, as `getCheckpoint()` gave it.
   * @param resumeInput - The answer.
   * @param options - Limits for the rest of the run, such as `timeoutMs`.
   * @example
   * ```typescript
   * // Process A — after a pause, persist the checkpoint:
   * const checkpoint = executor.getCheckpoint()!;
   * await redis.set(`session:${id}`, JSON.stringify(checkpoint));
   *
   * // Process B (possibly different server, same chart) — restore and resume:
   * const restored = JSON.parse(await redis.get(`session:${id}`));
   * const executor = new FlowChartExecutor(chart);
   * const result = await executor.resume(restored, { approved: true });
   * ```
   */
  async resume(
    checkpoint: FlowchartCheckpoint,
    resumeInput?: unknown,
    options?: ResumeOptions,
  ): Promise<ExecutorResult> {
    const admission = this.lease.acquire();
    this.failureState = new NativeFailureState();
    const terminal: NativeLegSettlement = { completed: false };
    let result!: ExecutorResult;
    try {
      // The exact latest checkpoint continues the immutable chart prepared for that root log.
      const storedControl = checkpoint === this.lastCheckpoint ? this.storedControl : undefined;
      const root = storedControl?.root ?? this.flowChartArgs.flowChart.root;
      // Every refusal happens in the plan — before any state below is touched,
      // so a rejected checkpoint leaves the executor (and its checkpoint) as it was.
      // The resumed leg's env, read ONCE, and its OWN correlation — refused here, before any state moves. Never
      // the paused leg's: the checkpoint carries none.
      const { env, correlation } = admitRunEnv(options?.env);
      const startedAtMs = Date.now();
      const { stageMap, subflows } = this.flowChartArgs.flowChart;
      const planned = planResume({ root, stageMap, subflows }, checkpoint, resumeInput, () =>
        armExecutorRun(options, env, undefined, startedAtMs),
      );
      // Awaited only when a lazy chart had to be loaded: another await would move the events of every other resume.
      const plan = planned instanceof Promise ? await planned : planned;

      // This executor's own latest pause: reuse the runtime (it holds that pause's heap and log). Any other
      // checkpoint — a fresh executor, an older pause, another executor's — seeds a NEW runtime from
      // `checkpoint.sharedState`. Either way a NEW runId (a distinct logical run).
      const existingRuntime =
        this._hasRunBefore && this.isLatestPause(checkpoint, plan.checkpoint)
          ? (this.traverser.getRuntime() as InstanceType<typeof ExecutionRuntime>)
          : undefined;
      // The record (P6): the same executor continues its root log, and its sink; a fresh one opens a new root log.
      const sinkOption = this.flowChartArgs.sink;
      const reused = existingRuntime && this.record ? this.record : undefined;
      reused?.beginLeg();
      if (existingRuntime && !storedControl) storedControlFor(existingRuntime.executionHistory)?.dynamic();
      const record = sinkOption && (reused ?? new RunRecord(sinkOption));
      const resumedFrom = plan.checkpoint.pausedExecution?.runId;

      // A resumed leg has its own deadline (per leg, like the loop budget): only what is passed HERE. Armed from the
      // env as admitted (`admitRunEnv`, one read), so the deadline and the correlation read the same snapshot. Armed
      // BEFORE the runId, the counters and the checkpoint move (the order `run()` uses), so a refused signal leaves
      // the paused checkpoint in place.
      const armed = armExecutorRun(options, env, record, startedAtMs);
      this.openNativeLeg(admission, root, terminal, armed, startedAtMs, correlation);
      seedCounters(plan.checkpoint, this._executionCounter, this._visitCounts);
      this.lastCheckpoint = undefined;
      this.traverser = disposeOnThrow(armed, () =>
        this.createTraverser(root, armed.signal, undefined, armed.env, options?.maxDepth, options?.maxIterations, {
          // Clone-in: `initialContext` seeds the fresh SharedMemory with a
          // top-level-only merge — nested objects would alias the caller's checkpoint.
          initialContext: structuredClone(plan.checkpoint.sharedState),
          preserveRecorders: true,
          ...(existingRuntime ? { existingRuntime, storedControl } : {}),
          resume: plan.entry,
          ...(plan.checkpoint.redactionMarks && { redactionMarks: plan.checkpoint.redactionMarks }),
          ...(correlation && { correlation }),
          ...(record && {
            record: {
              link: record,
              meta: openingMeta(
                this.flowChartArgs,
                () => this._currentRunId,
                root,
                correlation,
                armed.deadline,
                resumedFrom,
              ),
            },
          }),
        }),
      );
      this._hasRunBefore = true;
      this.storedControl = existingRuntime ? storedControl : undefined;
      // The same root log goes on under this leg: the leg is noted beside it, so the stored record names its runId.
      if (record && existingRuntime) {
        existingRuntime.noteRecord(
          'resume',
          record.serve({
            runId: this._currentRunId,
            ...(resumedFrom !== undefined && { resumedFrom }),
            ...(correlation && { correlation }),
            ...(armed.deadline !== undefined && { deadline: armed.deadline }),
          }),
        );
      }
      this.record = record;
      this.captureSignal =
        this.flowChartArgs.captureCoverage || this.flowChartArgs.dials.readSources ? armed.signal : undefined;
      // A fresh-executor resume also starts a segment, never a newly observed whole workflow.
      (this.traverser.getRuntime() as ExecutionRuntime).capture?.limit('resumed-segment');
      readyNativeRun(this);
      // Before the traversal on purpose: `onResume` precedes `onRunStart`.
      disposeOnThrow(armed, () =>
        announceResume(plan, resumeInput, {
          runId: this._currentRunId,
          executionCount: this._executionCounter.value,
          observers: this.observers,
          ...(terminal.frame && { producer: terminal.frame }),
          ...(correlation && { correlation }),
        }),
      );

      if (record) {
        result = await this.settleRecorded(armed, record);
        terminal.completed = true;
      } else {
        try {
          result = await this.traverser.execute();
          this.finishUnrecordedLeg('completed', terminal);
        } catch (error: unknown) {
          result = this.pausedOrThrow(error);
          this.finishUnrecordedLeg('paused', terminal);
        } finally {
          armed.dispose();
        }
      }
    } catch (error: unknown) {
      this.failureState.finish(error);
      this.finishCapture('failed', error);
      terminal.escaped = { reason: error };
    } finally {
      try {
        const pending = this.finishNativeLeg(terminal);
        if (pending) await pending;
      } finally {
        terminal.frame?.retire();
        admission.release();
      }
    }
    return nativeLegResult(terminal, result);
  }

  /**
   * Whether `stored` is this executor's latest pause — the one its live runtime is still paused at. The same
   * object, or a copy naming the same paused execution (runId + runtimeStageId).
   */
  private isLatestPause(stored: FlowchartCheckpoint, decoded: FlowchartCheckpoint): boolean {
    const latest = this.lastCheckpoint;
    if (latest === undefined) return false;
    if (stored === latest) return true;
    const own = latest.pausedExecution;
    const named = decoded.pausedExecution;
    return (
      own !== undefined &&
      named !== undefined &&
      own.runId === named.runId &&
      own.runtimeStageId === named.runtimeStageId
    );
  }

  /** Admit the same native origin and armed signals on a fresh run and a resume. */
  private openNativeLeg(
    admission: RunAdmission,
    root: StageNode,
    terminal: NativeLegSettlement,
    armed: ArmedRun,
    startedAtMs: number,
    correlation: RunCorrelation | undefined,
  ): void {
    this._currentRunId = generateRunId();
    this.nativeClosure?.reset();
    admission.bindRunId(this._currentRunId);
    disposeOnThrow(armed, () =>
      beginNativeRun(this, { kind: 'leg', runId: this._currentRunId, startedAtMs, correlation }, root, terminal, armed),
    );
  }

  private finishUnrecordedLeg(status: 'completed' | 'paused', terminal: NativeLegSettlement): void {
    // Terminal flush (RFC-001 Block 8): "one beat behind" never becomes "lost at exit".
    if (status === 'completed') this.observers.deferredTier?.terminalFlush();
    this.failureState.complete();
    this.finishCapture(status);
    terminal.completed = true;
  }

  /** The one terminal law for run and resume; no promise or extra await without cleanup. */
  private finishNativeLeg(terminal: NativeLegSettlement): Promise<void> | undefined {
    const frame = terminal.frame;
    if (!frame) return;
    retireLegComponentObservations(frame);
    frame.retire();
    const paused = terminal.completed && this.isPaused();
    const pending = retireComponentControl(frame, {
      kind: terminal.completed ? (paused ? 'paused' : 'completed') : 'failed',
    });
    if (!pending) return;
    return pending.then((failures) => {
      reportFinalizationFailures(this.flowChartArgs.flowChart.logger ?? defaultLogger, 0, failures.count);
      if (paused) return;
      terminal.cleanupFailure = failures.first;
      if (!terminal.escaped && failures.first) {
        this.failureState = new NativeFailureState();
        this.failureState.finish(failures.first.reason);
      }
    });
  }

  /**
   * The settle of a leg that threw: flush the deferred tier (the OUTERMOST
   * handler — a pause re-throws through subflow traversers without exit
   * events, so per-traverser hooks would miss it), then turn a pause into a
   * detached checkpoint (`checkpoint.ts`) and a `PausedResult`; anything else
   * is rethrown.
   */
  private pausedOrThrow(error: unknown): PausedResult {
    this.observers.deferredTier?.terminalFlush();
    if (isPauseSignal(error)) {
      const redactionMarks = this.redactionRule.marksForCheckpoint();
      const runtime = this.traverser.getRuntime() as ExecutionRuntime;
      const capture = runtime.capture?.runId === this._currentRunId ? runtime.capture : undefined;
      // Checkpoint creation cannot depend on a prior servedSnapshot() to notice active redaction.
      if (capture && runtime.rootStageContext.getPolicy().redaction?.isInert() === false)
        capture.limit('redaction-active');
      this.lastCheckpoint = buildPauseCheckpoint(error, this.traverser, {
        ...(capture && { capture: runtime.captureSnapshot(runtime.executionHistory.length) }),
        runId: this._currentRunId,
        executionCount: this._executionCounter.value,
        visitCounts: this._visitCounts,
        ...(redactionMarks && { redactionMarks }),
      });
      return { paused: true, checkpoint: this.lastCheckpoint } satisfies PausedResult;
    }
    throw error;
  }

  /**
   * The settle of a leg that writes its record (10.1, P6) — the 10.0 settle (`run()` / `resume()`), then the root
   * log's closing entry with how the leg ended, then (`flush: 'auto'`) the adapter's flush, all before the leg
   * counts as finished. A leg without a sink never comes here: its settle has no extra await.
   *
   * The leg's own error always wins. A run that finished but lost an entry under `onFailure: 'fail'` rejects with
   * the `RecordSinkError`.
   */
  private async settleRecorded(armed: ArmedRun, record: RunRecord): Promise<ExecutorResult> {
    try {
      return await this.settleRecordedLeg(armed, record);
    } finally {
      armed.dispose();
    }
  }

  private async settleRecordedLeg(armed: ArmedRun, record: RunRecord): Promise<ExecutorResult> {
    const runtime = this.traverser.getRuntime() as InstanceType<typeof ExecutionRuntime>;
    let outcome: LogOutcome;
    let result: ExecutorResult | undefined;
    let failure: { error: unknown } | undefined;
    try {
      try {
        result = await this.traverser.execute();
        // Terminal flush (RFC-001 Block 8) — same boundary contract as run().
        this.observers.deferredTier?.terminalFlush();
        outcome = 'ok';
      } catch (error: unknown) {
        try {
          result = this.pausedOrThrow(error);
          outcome = 'paused';
        } catch (thrown: unknown) {
          failure = { error: thrown };
          outcome = 'failed';
        }
      }
      const seal = outcome === 'ok' && storedControlFor(runtime.executionHistory)?.seal;
      runtime.closeRecord(outcome, {
        ...(seal && (await seal(this._currentRunId))),
        runId: this._currentRunId,
        ...(failure && { error: closingError(failure.error, this.redactionRule, this.failureState) }),
      });
      // Bounded: a flush that never settles is a loss, never a run held open (the time left, else 30 s).
      if (record.flushMode === 'auto') await record.flush(autoFlushMs(armed.deadline), true);
    } catch (error: unknown) {
      this.failureState.finish(error);
      this.finishCapture('failed', error);
      throw error;
    }
    if (failure) {
      this.failureState.finish(failure.error);
      this.finishCapture('failed', failure.error);
      await this.saveCaptureHistory(runtime, record);
      throw failure.error;
    }
    if (record.fatal) {
      this.failureState.finish(record.fatal);
      this.finishCapture('failed', record.fatal);
      await this.saveCaptureHistory(runtime, record);
      throw record.fatal;
    }
    this.finishCapture(outcome === 'paused' ? 'paused' : 'completed');
    await this.saveCaptureHistory(runtime, record);
    if (record.fatal) {
      // The native prefix already ended; a later storage rejection owns no successful stage.
      this.failureState.finish(record.fatal);
      throw record.fatal;
    }
    this.failureState.complete();
    return result as ExecutorResult;
  }

  private saveCaptureHistory(runtime: ExecutionRuntime, record: RunRecord): Promise<void> {
    if (!record.captureOptions) return Promise.resolve();
    this.captureHistoryLease ??= { pending: false };
    return persistCaptureHistory(
      runtime,
      record,
      () => servedSnapshot(this.traverser, this.observers, undefined, undefined, true),
      this.captureHistoryLease,
      this.flowChartArgs.captureClosure ? this.nativeClosure?.result ?? NO_CLOSED_CAPTURE : undefined,
    );
  }

  private finishCapture(status: 'completed' | 'paused' | 'failed', error?: unknown): void {
    const signal = this.captureSignal;
    this.captureSignal = undefined;
    const runtime = this.traverser.getRuntime() as ExecutionRuntime;
    const capture = runtime.capture;
    if (!capture || capture.runId !== this._currentRunId) return;
    const cancelled = status === 'failed' && isCancelled(signal) && error === signal?.reason;
    if (status === 'completed' && this.traverser.getBreakState().shouldBreak) capture.limit('execution-broken');
    capture.end(cancelled ? 'cancelled' : status, status === 'failed' ? this.failureState.result : undefined);
    runtime.captureExtent?.seal(runtime.executionHistory.length);
    runtime.readSources?.seal(runtime.executionHistory.length);
    if (this.flowChartArgs.captureClosure && !this.nativeClosure?.sealed) {
      (this.nativeClosure ??= new NativeClosureState()).closeOnce(() =>
        cutNativeCapture(runtime, {
          snapshot: () => servedSnapshot(this.traverser, this.observers, undefined, undefined, true),
          initialState: (value) => this.redactionRule.retainState(value, LOG_PLACEHOLDER) as Record<string, unknown>,
          selected: () => this.failureState.selected,
          serve: (value) => this.redactionRule.retainBoundary(value, LOG_PLACEHOLDER),
          maxBytes: () => Math.min(1024 * 1024, this.record?.captureOptions?.maxBytes ?? 1024 * 1024),
        }),
      );
    }
  }

  // ─── Recorders (the register lives in `attach.ts`) ───

  /**
   * Plugs in a recorder for what happens inside a step: each read, each write, and what was kept at the end of it.
   *
   * Attach a ScopeRecorder to observe data operations (reads, writes, commits)
   * on every stage scope. Call before run(). **Idempotent by `id`** (replaced,
   * never duplicated). `{ delivery: 'deferred' }` moves it off the hot path —
   * delivered at the next microtask checkpoint; re-attaching an id on the
   * other tier SWAPS tiers (`docs/guides/observers-deferred.md`).
   *
   * @param recorder - The recorder.
   * @param options - When the recorder hears each event, as for `attachCombinedRecorder()`.
   * @example
   * ```typescript
   * executor.attachScopeRecorder(new MetricRecorder());
   * executor.attachScopeRecorder(new MetricRecorder('my-metrics')); // replaces same id
   * ```
   */
  attachScopeRecorder(recorder: ScopeRecorder, options?: AttachRecorderOptions): void {
    this.observers.attachScope(recorder, options);
  }

  /** Detach all scope Recorders with the given ID — both delivery tiers. */
  detachScopeRecorder(id: string): void {
    this.observers.detachScope(id);
  }

  /** Returns a defensive copy of attached scope Recorders (both tiers). */
  getScopeRecorders(): ScopeRecorder[] {
    return this.observers.scopeList();
  }

  /**
   * Plugs in a recorder for the way that the run takes: decisions, loops, tries and pauses.
   *
   * Attach a FlowRecorder to observe control flow events. Automatically
   * enables narrative. Must be called before run(). Idempotent by `id`;
   * `{ delivery: 'deferred' }` as for `attachScopeRecorder`.
   *
   * @param recorder - The recorder.
   * @param options - When the recorder hears each event, as for `attachCombinedRecorder()`.
   */
  attachFlowRecorder(recorder: FlowRecorder, options?: AttachRecorderOptions): void {
    this.observers.attachFlow(recorder, options);
  }

  /** Detach all FlowRecorders with the given ID — both delivery tiers. */
  detachFlowRecorder(id: string): void {
    this.observers.detachFlow(id);
  }

  /** Returns a defensive copy of attached FlowRecorders (both tiers). */
  getFlowRecorders(): FlowRecorder[] {
    return this.observers.flowList();
  }

  /**
   * Plugs in a recorder. It hears each moment that it has a function for.
   *
   * Attach a recorder to every channel (scope, flow, emit) it has OWN `on*`
   * methods for — preferred over single-channel calls, where forgetting one
   * silently loses events. Idempotent by `id` across all channels; a flow
   * method enables the narrative; `delivery` comes from the options or the
   * recorder's own field.
   *
   * @param recorder - The recorder: one of the library, or your own object.
   * @example
   * ```typescript
   * const audit: CombinedRecorder = {
   *   id: 'audit',
   *   onWrite: (e) => log('scope write', e.key),
   *   onDecision: (e) => log('routed to', e.chosen),
   * };
   * executor.attachCombinedRecorder(audit);
   * ```
   */
  attachCombinedRecorder(recorder: CombinedRecorder, options?: AttachRecorderOptions): void {
    this.observers.attachCombined(recorder, options);
  }

  /**
   * Unplugs a recorder.
   *
   * Detach a combined recorder from every channel it was attached to (safe if never attached).
   *
   * @param id - The `id` of the recorder.
   */
  detachCombinedRecorder(id: string): void {
    this.detachScopeRecorder(id);
    this.detachFlowRecorder(id);
  }

  /**
   * Plugs in a recorder for what the steps send with `$emit()`, `$log()` and the like.
   *
   * Attach an `EmitRecorder` for `scope.$emit(name, payload)` events. It rides
   * the scope list, so `onEmit` fires exactly once per event. Idempotent by `id`.
   *
   * @param recorder - The recorder.
   * @param options - When the recorder hears each event, as for `attachCombinedRecorder()`.
   * @example
   * ```typescript
   * executor.attachEmitRecorder({
   *   id: 'token-meter',
   *   onEmit: (e) => {
   *     if (e.name === 'agentfootprint.llm.tokens') trackTokens(e.payload);
   *   },
   * });
   * ```
   */
  attachEmitRecorder(recorder: EmitRecorder, options?: AttachRecorderOptions): void {
    this.attachScopeRecorder(recorder as ScopeRecorder, options);
  }

  /** Detach an `EmitRecorder` by id. Safe to call if never attached. */
  detachEmitRecorder(id: string): void {
    this.detachScopeRecorder(id);
  }

  /** Returns a defensive copy of attached recorders (both tiers) that implement `onEmit`. */
  getEmitRecorders(): EmitRecorder[] {
    return this.getScopeRecorders().filter(
      (r): r is EmitRecorder => typeof (r as { onEmit?: unknown }).onEmit === 'function',
    );
  }

  // ─── Detach (T4) ───
  // Bare-executor entry points for fire-and-forget child charts. From inside a
  // stage use `scope.$detachAndJoinLater(...)` / `scope.$detachAndForget(...)`,
  // which mint refIds from the calling stage; these use `__executor__`.

  /**
   * Starts another flow from outside a chart, and gives you a handle, so that you can wait for it later.
   *
   * Detach a child flowchart on the given driver and return a `DetachHandle`
   * the caller can `wait()` on (Promise) or read `.status` from (sync). The
   * driver is REQUIRED — there is no library default.
   *
   * @param driver - Decides when the other flow starts, such as `microtaskBatchDriver`.
   * @param child - The flow to start.
   * @param input - What the other flow gets as its input.
   * @example
   * ```typescript
   * import { microtaskBatchDriver } from 'footprintjs/detach';
   *
   * const exec = new FlowChartExecutor(parentChart);
   * const handle = exec.detachAndJoinLater(microtaskBatchDriver, telemetryChart, { event: 'x' });
   * await handle.wait(); // optional
   * ```
   */
  detachAndJoinLater(
    driver: import('../detach/types.js').DetachDriver,
    child: import('../builder/types.js').FlowChart,
    input?: unknown,
  ): import('../detach/types.js').DetachHandle {
    return _detachAndJoinLater(driver, child, input, '__executor__', this.activeExplainCapture());
  }

  /**
   * Starts another flow from outside a chart, and does not wait for it.
   *
   * Detach a child flowchart on the given driver and DISCARD the handle — for
   * fire-and-forget side effects. A child's error lands on the discarded handle;
   * for observable detach prefer `detachAndJoinLater` + `.wait().catch()`.
   *
   * @param driver - Decides when the other flow starts, such as `microtaskBatchDriver`.
   * @param child - The flow to start.
   * @param input - What the other flow gets as its input.
   */
  detachAndForget(
    driver: import('../detach/types.js').DetachDriver,
    child: import('../builder/types.js').FlowChart,
    input?: unknown,
  ): void {
    _detachAndForget(driver, child, input, '__executor__', this.activeExplainCapture());
  }

  private activeExplainCapture() {
    if (!this.flowChartArgs.explainCapture || !this.lease.owns(this._currentRunId)) return undefined;
    const capture = this.traverser.getRuntime().rootStageContext.capture;
    return capture?.runId === this._currentRunId ? capture : undefined;
  }

  /**
   * Gives you the story of the run, one entry for each sentence.
   *
   * The executor-owned narrative view; `.map(e => e.text)` for flat strings.
   * `enableNarrative(options)` configures this view. Attaching a flow recorder
   * also enables it, but that recorder's options and entries remain independent
   * (read an attached `narrative()` instance with `recorder.getEntries()`).
   * Same-executor resume retains history; a fresh executor records its resumed
   * leg only. The internal narrator is not an attached snapshot recorder row.
   */
  getNarrativeEntries(): CombinedNarrativeEntry[] {
    if (this.observers.combinedRecorder) {
      return this.observers.combinedRecorder.getEntries();
    }
    const flowSentences = this.traverser.getNarrative();
    return flowSentences.map((text) => ({ type: 'stage' as const, text, depth: 0 }));
  }

  /**
   * Runs the flow until it ends, or until it waits for an answer.
   *
   * Execute the chart. Resolves when the run finishes — or pauses, if a
   * pausable stage returned data (check `isPaused()` afterward).
   *
   * @param options `{ input, env }` — `input` is the frozen business input
   *   (read in a stage via `scope.$getArgs()`); `env` is infrastructure context
   *   like `{ signal, timeoutMs, traceId }` (read via `scope.$getEnv()`); `deadline` / `timeoutMs` give the run
   *   its deadline (`env.deadline`, `scope.$attempt().timeLeftMs()`).
   *
   * After it resolves, read results off the executor:
   * - `getSnapshot()` — full state, commit log, execution tree.
   * - `getNarrativeEntries()` — the plain-English trace (call `enableNarrative()`
   *   or attach a `narrative()` recorder first).
   * - `isPaused()` — true if a stage paused; then use `getCheckpoint()` / `resume()`.
   *
   * One run at a time per executor — it holds per-run state (runId, recorders,
   * checkpoint). Create one executor per concurrent run.
   */
  async run(options?: RunOptions): Promise<ExecutorResult> {
    // A failed entry leaves no side effects: the guard FIRST (the in-flight
    // run stays untouched), validation before the timeout timer exists.
    const admission = this.lease.acquire();
    this.failureState = new NativeFailureState();
    const terminal: NativeLegSettlement = { completed: false };
    let result!: ExecutorResult;
    try {
      const args = this.flowChartArgs;
      const { flowChart, sink } = args;
      const storedControl = prepareExecutionChart(args, Boolean(this.redactionPolicy));
      const root = storedControl?.root ?? flowChart.root;
      let validatedInput = options?.input;
      if (validatedInput !== undefined && flowChart.inputSchema) {
        validatedInput = validateInput(flowChart.inputSchema, validatedInput);
      }
      // The env, read ONCE, and the run's correlation, before anything moves: a refused `traceparent` leaves no
      // side effect, and the stages see the same snapshot the correlation was read from (`admitRunEnv`).
      const { env, correlation } = admitRunEnv(options?.env);

      // The run's one signal and its deadline (`armRun`): `signal`, `env.signal`, `deadline` / `timeoutMs` /
      // `env.deadline`, composed from the ADMITTED env — and stamped on the env stages read. Armed after the
      // admission, so a refused `traceparent` leaves no timer; disposed on every exit.
      const startedAt = Date.now(); // read BEFORE arming, so `timeoutMs` equal to the declared budget never warns
      // The run's record (P6): a fresh one per run — its `'fail'` stop is one more source of the run's signal.
      const record = sink && new RunRecord(sink, storedControl?.retain);
      const armed = armExecutorRun(options, env, record);
      // A deadline shorter than the chart's declared `.budget(ms)`: a dev-mode warning, once per chart (P5).
      disposeOnThrow(armed, () => warnDeadlineUnderBudget(flowChart, armed.deadline, startedAt, root.name));

      this.openNativeLeg(admission, root, terminal, armed, startedAt, correlation);
      this.lastCheckpoint = undefined;
      this.storedControl = storedControl;
      this._executionCounter = { value: 0 };
      this._visitCounts = new Map();
      // Lifecycle setup attaches observers after validation/origin admission and before
      // this existing reset. Reused recorder instances still clear exactly once.
      disposeOnThrow(armed, () => this.observers.clearForRun());
      this.traverser = disposeOnThrow(armed, () =>
        this.createTraverser(root, armed.signal, validatedInput, armed.env, options?.maxDepth, options?.maxIterations, {
          storedControl,
          ...(correlation && { correlation }),
          ...(record && {
            record: {
              link: record,
              meta: openingMeta(args, () => this._currentRunId, root, correlation, armed.deadline),
            },
          }),
        }),
      );
      this._hasRunBefore = true; // only an admitted traverser supplies a runtime for later resume()
      // Set once the leg's traverser exists, so a snapshot never pairs one run's state with another's sink stats.
      this.record = record;
      this.captureSignal = args.captureCoverage || args.dials.readSources ? armed.signal : undefined;
      readyNativeRun(this);
      if (record) {
        result = await this.settleRecorded(armed, record);
        terminal.completed = true;
      } else {
        try {
          result = await this.traverser.execute();
          this.finishUnrecordedLeg('completed', terminal);
        } catch (error: unknown) {
          result = this.pausedOrThrow(error);
          this.finishUnrecordedLeg('paused', terminal);
        } finally {
          armed.dispose();
        }
      }
    } catch (error: unknown) {
      this.failureState.finish(error);
      this.finishCapture('failed', error);
      terminal.escaped = { reason: error };
    } finally {
      try {
        const pending = this.finishNativeLeg(terminal);
        if (pending) await pending;
      } finally {
        terminal.frame?.retire();
        admission.release();
      }
    }
    return nativeLegResult(terminal, result);
  }

  /**
   * Waits until the recorders have heard everything. Call it before the program stops.
   *
   * Flush the deferred-observer backlog, then await async listener completions
   * under a deadline — call before a serverless process freezes or exits.
   * Zeros when no deferred observer was attached; `pending > 0` reports what
   * was still outstanding at the deadline. `timeoutMs` defaults to 30 000;
   * `Infinity` waits for every listener and arms no timer, and a limit past
   * 2^31 − 1 ms is waited in full (`timers/longTimeout.ts`).
   */
  drainObservers(opts?: {
    /** The longest to wait, in milliseconds. Without it, that is 30 seconds. */
    timeoutMs?: number;
  }): Promise<ObserverDrainResult> {
    const tier = this.observers.deferredTier;
    if (!tier) return Promise.resolve({ done: 0, failed: 0, pending: 0 });
    return tier.drain(opts);
  }

  /**
   * Waits until the sink has written what it still holds. Call it before the program stops.
   *
   * Flush the record sink (10.1, P6): await the adapter's `flush()` — for an executor built with
   * `sink: { adapter, flush: 'manual' }`, or before a serverless process freezes. `timeoutMs` bounds the wait; a
   * flush still running then is `pending` (and keeps running). Without `timeoutMs` it waits until the flush settles,
   * with no limit (unlike `drainObservers`, whose default is 30 000). A given limit follows the one long-timer law:
   * `Infinity` waits for the flush and arms no timer, a limit past 2^31 − 1 ms is waited in full, and a value that
   * is not a number > 0 (`0`, `NaN`, a negative, `-Infinity`) gives up at once. A failed flush is counted on
   * `getSnapshot().sink`.
   * Done at once without a sink, or with an adapter that has no `flush`.
   *
   * @example
   * ```typescript
   * const executor = new FlowChartExecutor(chart, { sink: { adapter: fileSink(path), flush: 'manual' } });
   * await executor.run();
   * await executor.flushRecord({ timeoutMs: 2_000 });
   * ```
   */
  flushRecord(opts?: {
    /** The longest to wait, in milliseconds. Without it, there is no limit. */
    timeoutMs?: number;
  }): Promise<RecordFlushResult> {
    if (!this.record) return Promise.resolve({ done: true, failed: false, pending: false });
    return this.record.flush(opts?.timeoutMs);
  }

  // ─── Introspection ───

  /**
   * Gives you the state and the whole record of the last run.
   *
   * @param options.redact  `true` serves `sharedState` (and each subflow's
   *   `globalContext`) from the redacted mirror — the safe view to export. A
   *   no-op without a redaction policy. The commit log is redacted at write
   *   time regardless. Default `false`.
   * @param options.resumePrefix  `true` exposes missing pre-resume child settlement history.
   * @param options - With `{ redact: true }`, the state has placeholders for the secrets.
   *
   * **Treat `sharedState` as READ-ONLY.** In production it is a live view of
   * engine memory; in dev mode a deep-frozen clone, so a mutation throws.
   */
  getSnapshot(options?: SnapshotOptions): RuntimeSnapshot {
    return servedSnapshot(this.traverser, this.observers, options, this.record?.stats());
  }

  /** @internal */
  getRuntime() {
    return exposeLiveRuntime(this.traverser.getRuntime());
  }

  /** @internal */
  setRootObject(path: string[], key: string, value: unknown): void {
    this.traverser.setRootObject(path, key, value);
  }

  /** @internal */
  getBranchIds() {
    return this.traverser.getBranchIds();
  }

  /** @internal */
  getRuntimeRoot(): StageNode {
    return this.traverser.getRuntimeRoot();
  }

  /** @internal */
  getRuntimeStructure(): SerializedPipelineStructure | undefined {
    return this.traverser.getRuntimeStructure();
  }

  /** @internal */
  getSubflowResults(): Map<string, SubflowResult> {
    return inspectChildResults(this.traverser);
  }

  /**
   * Returns the subflow manifest from an attached ManifestFlowRecorder.
   * Returns empty array if no ManifestFlowRecorder is attached.
   */
  getSubflowManifest(): ManifestEntry[] {
    return this.observers.getSubflowManifest();
  }

  /**
   * Returns the full spec for a dynamically-registered subflow.
   * Requires an attached ManifestFlowRecorder that observed the registration.
   */
  getSubflowSpec(subflowId: string): unknown | undefined {
    return this.observers.getSubflowSpec(subflowId);
  }
}

// Keep the original native doors even if a caller later modifies the public prototype.
const nativeChildPrototype = FlowChartExecutor.prototype;
const nativeChildMethods = [
  nativeChildPrototype.run,
  nativeChildPrototype.resume,
  nativeChildPrototype.getCheckpoint,
] as const;
