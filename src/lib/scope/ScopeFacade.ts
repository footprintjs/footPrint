/**
 * ScopeFacade — Base class that library consumers extend to create custom scope classes
 *
 * Wraps StageContext (from memory/) to provide a consumer-friendly API for
 * state access, debug logging, metrics, and recorder hooks.
 *
 * Consumers extend this class to add domain-specific properties:
 *
 * ```typescript
 * class MyScope extends ScopeFacade {
 *   get userName(): string { return this.getValue('name') as string; }
 *   set userName(value: string) { this.setValue('name', value); }
 * }
 * ```
 */
import { buildAttemptId, subflowSegmentsOf } from 'foottrace';

import { type CallHost, callErrorServing, callSeries, runCall } from '../attempt/call.js';
import type { DeclaredFailureOwner } from '../attempt/declared.js';
import { type EffectTarget, callTouches, recordedKeyOf } from '../attempt/effect.js';
import { observeCallAnswer, readCallEvidence, warnCallEvidenceRefused } from '../attempt/evidence.js';
import { admitAttemptName } from '../attempt/name.js';
import { observedRecord, ObservedSeriesBook, readObservedReport } from '../attempt/observed.js';
import { admitCallPolicy, attemptCeiling } from '../attempt/policy.js';
import { takeRetryLoopCall } from '../attempt/retryLoopContext.js';
import { attemptEndsAt } from '../attempt/runner.js';
import type {
  AttemptContext,
  AttemptError,
  CallOptions,
  DeclaredWrite,
  LateWrite,
  ObservedAttempt,
  RetryPolicy,
  RunCorrelation,
} from '../attempt/types.js';
import type { FlowChart } from '../builder/types.js';
import { hasCircularReference } from '../capture/circular.js';
import {
  detachAndForget as detachAndForgetSpawn,
  detachAndJoinLater as detachAndJoinLaterSpawn,
  detachKey,
} from '../detach/spawn.js';
import type { DetachDriver, DetachHandle } from '../detach/types.js';
import { isDevMode } from '../devMode.js';
import type { ExecutionEnv } from '../engine/types.js';
import { deadFrameMessage, lateAttemptMessage } from '../memory/borrowedMutation.js';
import type { Computation, OperandRead } from '../memory/derivation.js';
import { type EvidenceRule, type StageSources, RedactionRule } from '../memory/redaction.js';
import { CLEAR } from '../memory/redactionValues.js';
import type { RunFrame } from '../memory/RunFrame.js';
import { readOperand, stageComputation, StageContext } from '../memory/StageContext.js';
import { attemptError, bindFacadeSources, boundSources } from '../memory/stageErrorRetention/index.js';
import { serveOwnedError } from '../memory/stageErrorRetention/owned.js';
import { noteNativeCallStarted } from '../memory/stageOutsideInputs.js';
import { componentRecorders, hasComponentRecorders } from '../recorder/ComponentRunControl.js';
import type { HookFailure, HookPayload, ScopeHookName } from '../recorder/hooks.js';
import { fire, recorderFailureEvent } from '../recorder/hooks.js';
import { assertNotReadonly, createFrozenArgs } from './protection/readonlyInput.js';
import { firstTimeThisRun } from './runNotices.js';
import {
  hasNativeRunTarget,
  registerNativeCaptureTarget,
  registerNativeRunTarget,
  registerScopeRuntime,
  scopeRunFrame,
} from './runtime.js';
import type { CommitEvent, RedactionPolicy, RedactionReport, ScopeRecorder } from './types.js';

function stageEvent(stageName: string, context: StageContext) {
  return {
    stageName,
    stageId: context.stageId,
    runtimeStageId: context.runtimeStageId,
    pipelineId: context.runId,
    timestamp: Date.now(),
  };
}

interface DerivationPort {
  readonly context: StageContext;
  readonly rule: EvidenceRule;
  read(key: string, receipt: OperandRead): unknown;
  set(key: string, value: boolean | null, hidden: boolean, proof?: Computation): void;
}

/** Internal native port. A public caller cannot pass a proof to an ordinary setter. */
export let derivationPort: (target: object) => DerivationPort | undefined;

export class ScopeFacade {
  static {
    derivationPort = (target) => (target as ScopeFacade).#computation();
  }

  #computation(): DerivationPort | undefined {
    if (!hasNativeRunTarget(this, this._stageContext)) return undefined;
    return {
      context: this._stageContext,
      rule: this.rule.evidenceRule(() => this.stageSources()),
      read: (key, receipt) => ScopeFacade.#readAt(this, [], key, receipt),
      set: (key, value, hidden, proof) => ScopeFacade.#setAt(this, [], key, value, hidden, undefined, undefined, proof),
    };
  }

  public static readonly BRAND = Symbol.for('ScopeFacade@v1');

  /**
   * Shared sentinel returned by `_getSubflowPath()` for root-level stages
   * (no subflow nesting). Avoids per-call allocation of a fresh
   * `Object.freeze([])` on every `emitEvent` in the common no-subflow case.
   */
  private static readonly _EMPTY_SUBFLOW_PATH: readonly string[] = Object.freeze([]);

  protected _stageContext: StageContext;
  protected _stageName: string;
  protected readonly _readOnlyValues?: unknown;

  /** Cached deeply-frozen copy of readOnlyValues for getArgs(). Created once. */
  private readonly _frozenArgs: Record<string, unknown>;

  /** Execution environment — read-only, inherited from parent executor. */
  private readonly _executionEnv: Readonly<ExecutionEnv>;

  /** RFC-003 D2: true when `getArgs()` can return actual data — an empty
   *  `{}` read carries no information, so it is never flagged. */
  private readonly _hasArgs: boolean;

  /** RFC-003 D2: true when `getEnv()` can return actual data. */
  private readonly _hasEnv: boolean;

  /**
   * RFC-003 D2: keys this stage has TRACKED-read (via `getValue(key)`).
   * A silent read of a key in this set is SHADOWED — its read→write edge is
   * already captured, so it is not flagged as an untracked source. This is
   * what keeps TypedScope array-proxy internals (which always follow a
   * tracked property read) and `$batchArray` honest-but-quiet.
   */
  private readonly _trackedReadKeys = new Set<string>();

  private _recorders: ScopeRecorder[] = [];
  private readonly _producer: RunFrame | undefined;

  /**
   * Set by the commit observer: this stage's frame has flushed. A facade is
   * ONE stage execution's handle — the engine builds a fresh one per stage —
   * and every proxy the typed scope hands out is bound to it. A write arriving
   * after the commit comes from a handle held past its stage (a closure, a
   * module-level `let`) and would land in a buffer nothing ever commits: no
   * trace row, state unchanged. So it is refused ({@link assertLive}) instead
   * of lost. Sealing here and not on `StageContext` is deliberate: the frame
   * stays re-usable after commit by design (#13b — the engine's double-commit
   * paths and the subflow merge-back into a branch parent need it).
   */
  private _committed = false;

  /**
   * A rule of this facade's own — ONLY when its context carries none (bare
   * contexts in unit tests). Under an executor the rule lives on the context
   * tree and this stays unset; see {@link rule}.
   */
  private _localRule?: RedactionRule;

  /**
   * The run's correlation (10.1), installed by the executor's composed scope factory
   * (`RunObservers · composeScopeFactory`) — stamped LAST on every scope and emit event this facade fires,
   * only when present, so a run without one fires byte-identical events.
   */
  private _correlation?: RunCorrelation;

  /**
   * The attempt this facade was built for (P1b) — the runner's, read off the
   * context at construction. A facade is ONE attempt's handle: once that
   * attempt ends without an answer (its cap, the deadline, a cancellation, a
   * throw), the function behind it may still be running, and anything it
   * touches through this facade is refused ({@link refuseIfAttemptEnded}) —
   * a write or an emit is also recorded on the stage. Absent for a stage the
   * runner does not run: nothing is fenced, as before.
   */
  private readonly _attempt?: AttemptContext;

  /** The run's signal, for `$attempt()` of a stage the runner does not run. */
  private readonly _runSignal?: AbortSignal;

  /** `$call`s with `of > 1` in flight through this facade — a keyless touching call inside one is refused (P3). */
  private _retryingCalls = 0;

  /** This attempt's observed reports, grouped into series (P2) — made on the first report. */
  private _observedBook?: ObservedSeriesBook;

  constructor(context: StageContext, stageName: string, readOnlyValues?: unknown, executionEnv?: ExecutionEnv) {
    this._stageContext = context;
    this._stageName = stageName;
    this._readOnlyValues = readOnlyValues;
    this._frozenArgs = createFrozenArgs(readOnlyValues);
    bindFacadeSources(this._frozenArgs, context, readOnlyValues);
    this._executionEnv = Object.freeze({ ...executionEnv });
    this._hasArgs = Object.keys(this._frozenArgs).length > 0;
    this._hasEnv = Object.keys(this._executionEnv).length > 0;
    this._attempt = context.attempt;
    this._runSignal = context.runSignal;
    // The context must carry the rule BEFORE the first write, since the
    // context's write funnel is what marks a per-call redacted key on it.
    // Under an executor the context already has the run's rule (installed on
    // the root, inherited down) and this re-installs the same object; on a
    // bare context it installs a fresh one.
    this._stageContext.useRedactionRule(this.rule);

    // Register as commit observer so ScopeRecorder.onCommit fires when StageContext.commit() is called
    this._stageContext.setCommitObserver((mutations) => {
      this._onCommitFired(mutations);
    });
    registerNativeRunTarget(this, context);
    this._producer = scopeRunFrame(this);
    registerScopeRuntime(this, { target: this, handlesAssignments: false });
    if (context.capture || context.readSources?.observing) registerNativeCaptureTarget(this, context);
  }

  /**
   * The redaction rule this facade decides with — the SAME object its
   * `StageContext` retains with (`memory/redaction.ts`, the one owner). Under
   * an executor the rule is installed on the runtime root and inherited by
   * every context, so the facade simply reads it. On a bare context (unit
   * tests, hand-built scopes) the facade creates one and installs it on the
   * context, so the context's retention and the facade's recorder views
   * still share a single verdict.
   */
  private get rule(): RedactionRule {
    const shared = this._stageContext.getRedactionRule();
    if (shared) return shared;
    if (!this._localRule) {
      this._localRule = new RedactionRule();
      this._stageContext.useRedactionRule(this._localRule);
    }
    return this._localRule;
  }

  /**
   * Share a redacted-keys set across multiple ScopeFacade instances.
   * Call this to make redaction persist across stages in the same pipeline.
   * (Under an executor the run's rule already shares one set; this call is
   * then a no-op.)
   * @internal
   */
  useSharedRedactedKeys(sharedSet: Set<string>): void {
    this.rule.useMarkedKeys(sharedSet);
  }

  /**
   * Returns the current redacted-keys set (for sharing with other scopes).
   * @internal
   */
  getRedactedKeys(): Set<string> {
    return this.rule.markedKeys();
  }

  /**
   * Apply a declarative redaction policy. The policy is additive —
   * it works alongside manual `setValue(..., true)` calls.
   * @internal
   */
  useRedactionPolicy(policy: RedactionPolicy): void {
    this.rule.setPolicy(policy);
  }

  /**
   * Install the run's correlation — every scope and emit event this facade fires carries it; `undefined` clears
   * it. Engine-only (the composed scope factory calls it once per stage), like `useRedactionPolicy`.
   * @internal
   */
  useCorrelation(correlation: RunCorrelation | undefined): void {
    this._correlation = correlation;
  }

  /** @internal */
  getRedactionPolicy(): RedactionPolicy | undefined {
    return this.rule.getPolicy();
  }

  /**
   * Returns a compliance-friendly report of all redaction activity.
   * Never includes actual values — only key names, field names, and patterns.
   */
  getRedactionReport(): RedactionReport {
    return this.rule.report();
  }

  // ── ScopeRecorder Management ──────────────────────────────────────────────────

  attachScopeRecorder(recorder: ScopeRecorder): void {
    // Replace existing recorder with same ID (idempotent — prevents double-counting)
    this._recorders = this._recorders.filter((r) => r.id !== recorder.id);
    this._recorders.push(recorder);
  }

  detachScopeRecorder(recorderId: string): void {
    this._recorders = this._recorders.filter((r) => r.id !== recorderId);
  }

  getScopeRecorders(): ScopeRecorder[] {
    return [...this._recorders];
  }

  /** @internal */
  notifyStageStart(): void {
    this._invokeHook('onStageStart', stageEvent(this._stageName, this._stageContext));
  }

  /** @internal */
  notifyStageEnd(duration?: number): void {
    this._invokeHook('onStageEnd', {
      ...stageEvent(this._stageName, this._stageContext),
      duration,
    });
  }

  /** @internal */
  notifyPause(pauseData?: unknown): void {
    this._invokeHook('onPause', {
      ...stageEvent(this._stageName, this._stageContext),
      pauseData,
      channel: 'scope' as const,
    });
  }

  /** @internal */
  notifyResume(hasInput: boolean): void {
    this._invokeHook('onResume', {
      ...stageEvent(this._stageName, this._stageContext),
      hasInput,
      channel: 'scope' as const,
    });
  }

  /** @internal */
  notifyCommit(mutations: CommitEvent['mutations']): void {
    this._invokeHook('onCommit', {
      ...stageEvent(this._stageName, this._stageContext),
      mutations,
    });
  }

  /**
   * Refuse a write from a handle held past its stage (9.22.0). Throws with the
   * stage the handle came from; the engine's error path attributes the throw
   * to the stage that made the write.
   */
  private assertLive(key: string, channel: LateWrite['channel'] = 'state'): void {
    this.refuseIfAttemptEnded(key, channel);
    if (this._committed) {
      throw new Error(deadFrameMessage(this._stageName, this._stageContext.runtimeStageId, key));
    }
  }

  /**
   * The attempt fence (P1b): this facade's attempt has ended, so whatever the
   * abandoned function does now must not reach the stage — not its buffer, its
   * reads, its untracked sources or a recorder. Refused; a write or an emit is
   * recorded on the stage first (`StageSnapshot.lateWrites`, the name only),
   * a read (`channel` undefined) is not.
   */
  private refuseIfAttemptEnded(key: string, channel?: LateWrite['channel']): void {
    const attempt = this._attempt;
    if (attempt === undefined || !this._stageContext.hasAttemptEnded(attempt.attempt)) return;
    if (channel !== undefined) this._stageContext.recordLateWrite({ attempt: attempt.attempt, key, channel });
    throw new Error(lateAttemptMessage(this._stageName, attempt.series, attempt.attempt, key));
  }

  /**
   * The attempt this stage function runs in — `scope.$attempt()` (design
   * §3.1). Its `signal` aborts when the attempt must stop (its cap, the run's
   * deadline, a cancellation): pass it to `fetch` and SDK calls. Its
   * `timeLeftMs()` reads the run's deadline — time is an input the record
   * cannot replay, so with a deadline the read marks the stage's commit
   * `untrackedSources: ['env']`, as `getEnv()` does.
   *
   * A stage the attempt runner does not run (no retry policy, no `timeoutMs`,
   * no deadline) is attempt 1 of 1, with the run's signal and `Infinity` left.
   *
   * ```typescript
   * const t = scope.$attempt();
   * const res = await fetch(url, { signal: t.signal });
   * if (t.timeLeftMs() < 1_000) scope.summary = 'partial';
   * ```
   */
  getAttempt(): AttemptContext {
    const attempt = this._attempt;
    const observed = (report: ObservedAttempt) => this.recordObserved(report);
    if (attempt === undefined) {
      return Object.freeze({
        series: this._stageContext.runtimeStageId,
        attempt: 1,
        of: 1,
        signal: this._runSignal ?? NEVER_ABORTED,
        timeLeftMs: () => Infinity,
        observed,
      });
    }
    this.refuseIfAttemptEnded('$attempt');
    const context = this._stageContext;
    return Object.freeze({
      ...attempt,
      timeLeftMs: () => {
        // Read through a handle held past its attempt, it must not mark a LATER attempt's commit.
        this.refuseIfAttemptEnded('$attempt');
        if (attempt.deadline !== undefined) context.markUntrackedSource('env');
        return attempt.timeLeftMs();
      },
      observed,
    });
  }

  /** @internal For the optional declared-attempts entry point. */
  declaredFailureOwner(): DeclaredFailureOwner & { readonly context: StageContext; sealScope(): void } {
    const context = this._stageContext;
    const attempt = this._attempt?.attempt ?? 1;
    return {
      context,
      sealScope: () => {
        this._committed = true;
      },
      assertLive: () => {
        this.assertLive('declaredFailures', 'attempt');
        if (!context.declaredInvocationOpen || (this._attempt?.signal ?? this._runSignal)?.aborted) {
          throw new TypeError('declaredFailures: the stage invocation has ended');
        }
      },
      nextSeries: () => callSeries(context.runtimeStageId, attempt, context.nextCallOrdinal(attempt)),
      stage: (key, value, writes) => this.setValueAt([], key, value, undefined, undefined, writes),
    };
  }

  /**
   * A call to an outside system, made inside this stage — `scope.$call(target, fn, policy?)` (design §3.6, P2).
   * `fn` runs on the attempt runner under `policy` (none = ONE attempt, still recorded: a single call is evidence
   * too), and every attempt is an `AttemptRecord` of kind `'call'` on this stage's execution-tree node and on
   * `onAttempt` — its timing, outcome, failure category and the retry-or-stop decision, its error served under the
   * run's redaction rule.
   *
   * The call lives within this stage attempt: it is capped by the time the attempt has left (its cap, the run's
   * deadline) and `fn`'s `signal` aborts when the attempt does; once the attempt is over nothing of the call lands
   * and no further attempt of it starts (`attempt/call.ts`). `target` is a NAME from code — never a value.
   *
   * ```typescript
   * const quote = await scope.$call('stripe.quotes.create', (t) => stripe.quotes.create(body, { signal: t.signal }),
   *   { attempts: 3, timeoutMs: 10_000, backoffMs: (n) => 500 * n });
   * ```
   *
   * A call that CHANGES an outside system declares it (P3): `options.touches` names the system and
   * `options.idempotencyKey` the key every attempt is made under (`t.idempotencyKey`) — a value from the stage's
   * input or state, never from model output. A touching call that may retry without a key is refused here,
   * before anything is sent; each record says what its attempt did (`effect`), and a call that ends without an answer after any attempt left the
   * effect unknown rejects with `UnknownEffectError` — reconcile by the key, do not retry blindly.
   */
  call<T>(
    target: string,
    fn: (attempt: AttemptContext) => Promise<T> | T,
    policy?: RetryPolicy,
    options?: CallOptions,
  ): Promise<T> {
    const name = admitAttemptName('$call', 'target', target);
    const where = `$call('${name}')`;
    if (typeof fn !== 'function') throw new TypeError(`${where}: fn must be a function`);
    const admitted = admitCallPolicy(where, policy);
    const enclosing = (this._attempt?.of ?? 1) > 1 ? 'a stage' : this._retryingCalls > 0 ? 'a $call' : undefined;
    const touches = callTouches(where, options, admitted, enclosing);
    const serve = callErrorServing(options, (error) =>
      serveOwnedError(this.rule, error, boundSources(this._frozenArgs)),
    );
    if (touches !== undefined && touches.idempotencyKey === undefined) this._stageContext.markKeylessEffect();
    // From an ended attempt or a committed frame: refused (and recorded by name) before anything reaches outside.
    this.refuseLateCall(`call:${name}`);
    const context = this._stageContext;
    // A helper can outlive the stage's native wait. This first closed-prefix policy does not attest helpers.
    if (context.captureClosureTracking) context.captureExtent?.refuseClosure('helper-work-not-attested');
    const stageAttempt = this._attempt?.attempt ?? 1;
    const signal = this._attempt?.signal ?? this._runSignal;
    const deadline = attemptEndsAt(this._attempt);
    const ended = context.callsEndedSignal(stageAttempt);
    // While a call that may retry is in flight, a keyless touching call made inside it is refused (above).
    const retrying = attemptCeiling(admitted.attempts) > 1;
    if (retrying) this._retryingCalls += 1;
    let result: Promise<T>;
    try {
      result = this.startCall(name, fn, admitted, touches, stageAttempt, signal, deadline, ended, options, serve);
    } catch (error) {
      if (retrying) this._retryingCalls -= 1;
      throw error;
    }
    if (!retrying) return result;
    const release = () => {
      this._retryingCalls -= 1;
    };
    result.then(release, release);
    return result;
  }

  /** `runCall` with this stage attempt as its host (`call`). */
  private startCall<T>(
    name: string,
    fn: (attempt: AttemptContext) => Promise<T> | T,
    admitted: RetryPolicy,
    touches: { readonly system: string; readonly idempotencyKey?: string } | undefined,
    stageAttempt: number,
    signal: AbortSignal | undefined,
    deadline: number | undefined,
    ended: AbortSignal,
    options: CallOptions | undefined,
    serve: CallHost['serve'],
  ): Promise<T> {
    const context = this._stageContext;
    const loop = takeRetryLoopCall(this);
    const capture = readCallEvidence(options);
    const effect = touches === undefined ? undefined : this.callEffect(touches);
    const owner = context.runtimeStageId;
    let ordinal: number | undefined;
    let output: Readonly<Record<string, unknown>> = {};
    let outputRefused = false;
    let startedAttempt: number | undefined;
    let warned = false;
    const warnIfRefused = (refused: boolean) => {
      if (!refused || startedAttempt === undefined || warned || !isDevMode()) return;
      warned = true;
      warnCallEvidenceRefused();
    };
    const keep = (value: Readonly<Record<string, unknown>>) => {
      try {
        const kept = this.rule.retainDiagnostic(['logs', 'callEvidence'], value);
        return kept !== null && typeof kept === 'object' && !Array.isArray(kept)
          ? (kept as Readonly<Record<string, unknown>>)
          : {};
      } catch {
        return {};
      }
    };
    return runCall(name, fn, admitted, {
      openSeries: () => {
        ordinal = context.nextCallOrdinal(stageAttempt);
        return callSeries(owner, stageAttempt, ordinal);
      },
      ...(signal !== undefined && { signal }),
      ...(deadline !== undefined && { deadline }),
      ended,
      ...(effect !== undefined && { effect }),
      start: (identity) => {
        startedAttempt = identity.attempt;
        noteNativeCallStarted(context);
        output = {};
        outputRefused = false;
        warnIfRefused(capture.refused === true);
        const recordedKey = effect === undefined ? undefined : recordedKeyOf(effect);
        context.noteCallStart({
          ...identity,
          ...keep({
            ...capture.input,
            ...(capture.refused && { evidenceRefused: true }),
            ...(effect && { system: effect.system }),
            ...(recordedKey !== undefined && { idempotencyKey: recordedKey }),
          }),
        });
      },
      answer: (answer) => {
        const observed = observeCallAnswer(capture.observe, answer);
        output = observed.data;
        outputRefused = observed.refused === true;
        warnIfRefused(outputRefused);
      },
      delivered: (record) => {
        if (ordinal !== undefined)
          context.noteCallAnswerRead(buildAttemptId(owner, stageAttempt, { ordinal, attempt: record.attempt }));
      },
      // The frame's own commit state (every attempt's facade reads the same), never a facade flag.
      admits: (cut) => !context.committed && (cut || !(ended.aborted || this.attemptHasEnded())),
      serve,
      report: (record, structuredError) => {
        const served = loop ? Object.freeze({ ...record, retryLoop: loop.identity }) : record;
        const refused = capture.refused === true || outputRefused;
        warnIfRefused(refused);
        context.reportCallAttempt(
          served,
          structuredError,
          keep({ ...capture.input, ...output, ...(refused && { evidenceRefused: true }) }),
          startedAttempt === record.attempt && context.runtimeStageId === owner,
        );
        loop?.record(served);
      },
      refused: () => context.recordLateWrite({ attempt: stageAttempt, key: `call:${name}`, channel: 'attempt' }),
      observe: (report, at) => this.recordObserved(report, at.ended),
    });
  }

  /** @internal The explicit retry helper owns this state; the normal write path still owns retention/commit. */
  writeRetryLoopState(key: string, state: { readonly idempotencyKey: string }): void {
    const kept = this.serveRetryLoopKey(state.idempotencyKey);
    if (kept !== state.idempotencyKey) this.rule.inheritFields(key, ['idempotencyKey']);
    this.setValue(key, state);
  }

  /** @internal Exactly the existing P3 key-retention law; operational state keeps the real key. */
  serveRetryLoopKey(key: string): string {
    return this.rule.retainIdempotencyKey(key, this.stageSources());
  }

  /** What this stage's code may have copied a value from: `RedactionRule · retainStageText`, `serveThreshold`. */
  private stageSources(): StageSources {
    return { input: this._readOnlyValues, selectedReads: this._stageContext.taintedReads };
  }

  /** @internal What `decide()` / `select()` ask the run's rule: `RedactionRule · evidenceRule`, over this stage's sources. */
  decisionEvidenceRule(behind?: (value: unknown) => unknown): EvidenceRule {
    return this.rule.evidenceRule(() => this.stageSources(), behind);
  }

  /** @internal `decide()` / `select()`: a dev-mode warning said once per run, not on every pass of a loop (`runNotices.ts`). */
  noticeOnceThisRun(notice: string): boolean {
    return firstTimeThisRun(this.rule, notice);
  }

  /** @internal Loop state is durable data: never persist the thrown value, stack, cause or payload. */
  serveRetryLoopError(error: unknown): AttemptError {
    return attemptError(serveOwnedError(this.rule, error, boundSources(this._frozenArgs)));
  }

  /** A touching call's target, its key served for the records (`RedactionRule · retainIdempotencyKey`: by name and by its sources). */
  private callEffect(touches: { readonly system: string; readonly idempotencyKey?: string }): EffectTarget {
    const key = touches.idempotencyKey;
    if (key === undefined) return touches;
    // A key the stage built after reading a selected value — or from an input holding one — is served whole.
    const recordedKey = this.rule.retainIdempotencyKey(key, this.stageSources());
    return { ...touches, recordedKey };
  }

  /**
   * A `$call` from an ended attempt, or from a frame that has committed: recorded by name (`lateWrites`, channel
   * `'attempt'`) and refused — before anything reaches outside. The P1b fence first, so its message and record are
   * the same.
   */
  private refuseLateCall(key: string): void {
    this.refuseIfAttemptEnded(key, 'attempt');
    if (!this._stageContext.committed && !this._committed) return;
    this._stageContext.recordLateWrite({ attempt: this._attempt?.attempt ?? 1, key, channel: 'attempt' });
    throw new Error(deadFrameMessage(this._stageName, this._stageContext.runtimeStageId, key));
  }

  /**
   * An outside attempt an adapter reported — `AttemptContext.observed` on this stage's attempt or on one of its
   * calls' (P2). Read and validated first (a malformed report is the adapter's bug: a `TypeError`, and it never
   * reaches the record). A report that comes after its attempt ended — the call attempt it was made through, this
   * stage attempt, or the frame's commit — is recorded by name (`lateWrites`, channel `'attempt'`) and DROPPED,
   * never thrown: adapters report from an SDK's own callbacks, which may fire after the stage moved on, and an
   * observed attempt never changes control flow — in either direction. Its series opens at this stage attempt's call
   * level: an SDK's call is a call the stage attempt made, so a report made through a `$call` is that call's sibling.
   */
  private recordObserved(report: ObservedAttempt, callAttemptEnded = false): void {
    const read = readObservedReport(report);
    const key = `observed:${read.target}`;
    const context = this._stageContext;
    const stageAttempt = this._attempt?.attempt ?? 1;
    if (callAttemptEnded || this.attemptHasEnded() || context.committed || this._committed) {
      context.recordLateWrite({ attempt: stageAttempt, key, channel: 'attempt' });
      return;
    }
    const book = (this._observedBook ??= new ObservedSeriesBook(() =>
      callSeries(context.runtimeStageId, stageAttempt, context.nextCallOrdinal(stageAttempt)),
    ));
    const { record, structuredError } = observedRecord(read, {
      series: book.seriesFor(read),
      now: Date.now,
      serve: (error) => serveOwnedError(this.rule, error, boundSources(this._frozenArgs)),
    });
    context.reportCallAttempt(record, structuredError);
  }

  /** This facade's attempt has ended — the P1b fence is closed. */
  private attemptHasEnded(): boolean {
    const attempt = this._attempt;
    return attempt !== undefined && this._stageContext.hasAttemptEnded(attempt.attempt);
  }

  /** Called by StageContext.commit() observer. Converts tracked writes to CommitEvent format.
   *  A failure never aborts the traversal; one while building the event is reported to `onError`. */
  private _onCommitFired(mutations: Record<string, { value: unknown; operation: 'set' | 'update' | 'delete' }>): void {
    this._committed = true;
    if (!this._hasRecorders()) return;

    try {
      // `_stageWrites` already holds the retained form (the context retains
      // under the same rule); applying the verdict again here is idempotent
      // and keeps a key marked AFTER its write scrubbed at commit time.
      const commitMutations: CommitEvent['mutations'] = Object.entries(mutations).map(([key, entry]) => ({
        key,
        value: this.rule.retain([key], entry.value),
        operation: entry.operation,
      }));

      this.notifyCommit(commitMutations);
    } catch (error) {
      // A recorder's own throw is isolated by `_invokeHook`; what lands here is a failure to BUILD the notice
      // (e.g. `rule.retain`). It must not abort the traversal, but every recorder missed this `onCommit`, so it is
      // reported once, through the same route as a recorder's throw.
      this._routeFailure(error, this, 'onCommit');
    }
  }

  // ── Debug / Diagnostics ──────────────────────────────────────────────────
  //
  // These legacy methods still write to the `StageContext` diagnostic
  // side bags (logContext / errorContext / metricContext / evalContext) for
  // snapshot inclusion. They ALSO fire through the Emit channel so any
  // attached `EmitRecorder` sees them in real time — closing the
  // long-standing gap where `$debug`/`$metric` went to unobserved bags.

  addDebugInfo(key: string, value: unknown) {
    this.refuseIfAttemptEnded(`log.debug.${key}`, 'emit');
    const kept = this._stageContext.addDiagnostic('logs', key, value);
    this.emitEvent(`log.debug.${key}`, { key, value: kept, level: 'debug' });
  }

  addDebugMessage(value: unknown) {
    this.refuseIfAttemptEnded('log.debug.messages', 'emit');
    const kept = this._stageContext.addDiagnostic('logs', 'messages', [value]);
    this.emitEvent('log.debug.messages', { value: Array.isArray(kept) ? kept[0] : kept, level: 'debug' });
  }

  addErrorInfo(key: string, value: unknown) {
    this.refuseIfAttemptEnded(`log.error.${key}`, 'emit');
    const kept = this._stageContext.addDiagnostic('errors', key, value);
    this.emitEvent(`log.error.${key}`, { key, value: kept, level: 'error' });
  }

  addMetric(metricName: string, value: unknown) {
    this.refuseIfAttemptEnded(`metric.${metricName}`, 'emit');
    const kept = this._stageContext.addDiagnostic('metrics', metricName, value);
    this.emitEvent(`metric.${metricName}`, { name: metricName, value: kept });
  }

  addEval(metricName: string, value: unknown) {
    this.refuseIfAttemptEnded(`eval.${metricName}`, 'emit');
    const kept = this._stageContext.addDiagnostic('evals', metricName, value);
    this.emitEvent(`eval.${metricName}`, { name: metricName, value: kept });
  }

  // ── Emit — Phase 3 primary primitive ─────────────────────────────────────

  /**
   * Fire a structured event to every attached recorder implementing
   * `onEmit`. Synchronous, in-order, pass-through — no buffering.
   *
   * - **Fast-path**: zero allocation + zero cost when no recorders are
   *   attached (early return on empty list).
   * - **Enrichment**: library auto-adds `stageName`, `runtimeStageId`,
   *   `subflowPath`, `pipelineId`, `timestamp` to the event.
   * - **Redaction**: `RedactionPolicy.emitPatterns` regexes are matched
   *   against `name` — matched events have their payload replaced with
   *   `'[REDACTED]'` before dispatch.
   * - **Error isolation**: a throwing `onEmit` does not propagate — it is
   *   caught and routed to `onError` on remaining recorders, matching the
   *   pattern used by other scope events.
   *
   * Consumers call this via the `scope.$emit(name, payload)` scope method;
   * the method routes here via `createTypedScope`.
   */
  emitEvent(name: string, payload: unknown): void {
    // An ended attempt emits nothing — refused (and recorded) before the fast path, so the record does not depend
    // on whether a recorder happened to be attached.
    this.refuseIfAttemptEnded(name, 'emit');
    // Fast-path: zero work when no recorders are attached.
    if (!this._hasRecorders()) return;

    // Redaction: if the event name matches any emitPattern, replace payload
    // with '[REDACTED]' BEFORE constructing the event (no leak through
    // copy-on-write, no way for recorders to see the raw value).
    const finalPayload = this.rule.retainEmit(name, payload);
    const sourcePosition = this._stageContext.captureEmitPosition();

    // Build the enriched event once; pass the same reference to all
    // recorders under their read-only contract. Source coordinates are
    // captured before any inline hook or deferred tap observes the event.
    const event = {
      name,
      payload: finalPayload,
      stageName: this._stageName,
      runtimeStageId: this._stageContext.runtimeStageId,
      subflowPath: this._getSubflowPath(),
      pipelineId: this._stageContext.runId,
      timestamp: Date.now(),
      ...(sourcePosition === undefined ? {} : { sourcePosition }),
    } as const;

    // Dispatch with error isolation — the same `fire` loop and the same failure routing as
    // every other scope event: a throwing recorder's error reaches onError on the recorders;
    // the emit loop continues unaffected.
    fire(componentRecorders(this._producer, this._recorders), 'onEmit', this._correlated(event), this._routeFailure);
  }

  // ── Detach — fire-and-forget child flowchart execution ─────────────────
  //
  // Delegates to the shared `detach/spawn` helper, which mints a refId
  // from this stage's `runtimeStageId` and calls `driver.schedule()`.
  // Routed through `createTypedScope` as `scope.$detachAndJoinLater(...)`
  // and `scope.$detachAndForget(...)`.

  /** See `ScopeMethods.$detachAndJoinLater`. */
  detachAndJoinLater(driver: DetachDriver, child: FlowChart, input?: unknown): DetachHandle {
    this.refuseIfAttemptEnded(detachKey(child), 'detach');
    this._stageContext.captureExtent?.limit('detached-work-not-tracked');
    return detachAndJoinLaterSpawn(driver, child, input, this._stageContext.runtimeStageId, this._stageContext.capture);
  }

  /** See `ScopeMethods.$detachAndForget`. */
  detachAndForget(driver: DetachDriver, child: FlowChart, input?: unknown): void {
    this.refuseIfAttemptEnded(detachKey(child), 'detach');
    this._stageContext.captureExtent?.limit('detached-work-not-tracked');
    detachAndForgetSpawn(driver, child, input, this._stageContext.runtimeStageId, this._stageContext.capture);
  }

  /**
   * Build the subflowPath (outer → inner) for event enrichment.
   *
   * Parses from `runtimeStageId` which has the format
   * `[subflowPath/]stageId#executionIndex` (see `foottrace · subflowSegmentsOf`).
   * Subflow isolation prevents walking the parent-chain across boundaries,
   * so the runtimeStageId — globally unique, includes full path — is the
   * canonical source of truth for the subflow hierarchy at emit time.
   *
   * Examples:
   *   'seed#0'                 → []                    (root)
   *   'sf-inner/inner#5'       → ['sf-inner']
   *   'sf-a/sf-b/stage#3'      → ['sf-a', 'sf-b']      (nested)
   */
  private _getSubflowPath(): readonly string[] {
    const rtid = this._stageContext.runtimeStageId;
    if (!rtid) return ScopeFacade._EMPTY_SUBFLOW_PATH;
    // The grammar's one owner reads the path portion (`foottrace · subflowSegmentsOf`).
    const segments = subflowSegmentsOf(rtid);
    if (segments.length === 0) return ScopeFacade._EMPTY_SUBFLOW_PATH;
    return Object.freeze(segments);
  }

  // ── Non-Tracking State Inspection (for TypedScope proxy internals) ──────

  /**
   * Returns all state keys without firing onRead. Used by TypedScope ownKeys/has traps. A listing hands the stage names
   * and no value, so it never counts as a selected read.
   */
  getStateKeys(): string[] {
    this.refuseIfAttemptEnded('*');
    const snapshot = this._stageContext.inspectValue([], undefined);
    if (!snapshot || typeof snapshot !== 'object') return [];
    return Object.keys(snapshot as Record<string, unknown>);
  }

  /**
   * {@link hasKey} as a listing asks it, once per key (the TypedScope descriptor trap, under `Object.keys`, `for…in` and
   * a spread). The same answer and the same read row, but it hands the stage no value, so it never counts as a selected
   * read. `'k' in scope` stays {@link hasKey}: a question about one key by name.
   */
  listsKey(key: string): boolean {
    this.refuseIfAttemptEnded(key);
    return this._stageContext.inspectValue([], key) !== undefined;
  }

  /** Check key existence without firing onRead. Used by TypedScope has trap.
   *  Contract: returns false for keys never set OR keys set to undefined.
   *  This matches deleteValue() semantics (sets to undefined = deleted). */
  hasKey(key: string): boolean {
    this.refuseIfAttemptEnded(key);
    return this._stageContext.getValue([], key) !== undefined;
  }

  /** Read state without firing onRead. Used by array proxy getCurrent() to avoid
   *  phantom reads on internal array operations (.length, .has, iteration, etc.).
   *  The initial property access fires one tracked onRead via getValue(); subsequent
   *  internal array operations use this method to stay silent.
   *  NOTE: Like getValue(), returns the raw value to the caller. Redaction applies
   *  only to recorder dispatch — it does not filter the returned value. This matches
   *  the existing getValue() contract where user code always receives raw data.
   *
   *  RFC-003 D2: a silent read of a key this stage never TRACKED-read marks
   *  the stage's commit with `untrackedSources: ['silent']` — a causal slice
   *  built from onRead events would miss this dependency, and consumers must
   *  be told. Silent reads shadowed by a tracked read of the same key (the
   *  array-proxy pattern above) are not flagged: their edge is captured. A
   *  whole-state silent read (no key) is always flagged. */
  getValueSilent(key?: string): unknown {
    this.refuseIfAttemptEnded(key ?? '*');
    if (key === undefined || !this._trackedReadKeys.has(key)) {
      this._stageContext.markUntrackedSource('silent');
    }
    const value = this._stageContext.getValueDirect([], key);
    this._stageContext.noteUntrackedRead(key, value);
    return value;
  }

  /** `copy` is a full copy the typed scope made of `value` for user code (`$batchArray`): it carries the value's redaction rule. */
  copyOf(copy: unknown, value: unknown): void {
    this._stageContext.copyOfSelected?.(copy, value);
  }

  // ── State Access ─────────────────────────────────────────────────────────

  getInitialValueFor(key: string) {
    return this.readGlobalValue(key);
  }

  /** A root read past the tracked funnel: no row, but it still counts for the taint law. */
  private readGlobalValue(key: string): unknown {
    const value = this._stageContext.getGlobal?.(key);
    this._stageContext.noteUntrackedRead(key, value);
    return value;
  }

  /**
   * Tracked read of shared state.
   *
   * **Read values are BORROWED — do not mutate them.** Since the lazy buffer
   * (#13), reads before the stage's first write return references INTO
   * COMMITTED SHARED STATE, and reads after a write return references into
   * the stage's private transaction-buffer working copy (the eager engine
   * returned references into that working copy for ALL reads). Mutating a
   * returned value in place would corrupt state without a commit record —
   * write changes back via `setValue`/`updateValue` instead. TypedScope
   * consumers are safe automatically: the proxy routes every mutation
   * through `setValue`/`updateValue`/copy-on-write array ops.
   *
   * There is deliberately NO dev-mode freeze guard here: deep-freezing a
   * buffer-served read would freeze the stage's own working copy and make a
   * legitimate read-then-deep-write throw, and freezing a committed-state
   * read mutates an object shared with every other consumer of the live
   * state. See `src/lib/memory/README.md` ("Read values are borrowed").
   *
   * Recorder note: the `onRead` event below passes the SAME live reference
   * (no clone) unless field-level redaction scrubs a copy — recorders must
   * treat event values as read-only too.
   */
  getValue(key?: string) {
    return this.getValueAt([], key);
  }

  /**
   * Path-aware adapter access. Segments stay separate from literal dotted keys in STATE;
   * the recorder event's `key` is only a dot-joined display label, so `['user','ssn']` and
   * a literal top-level `'user.ssn'` produce the same event key (same for the writes below).
   */
  getValueAt(path: string[], key?: string) {
    return ScopeFacade.#readAt(this, path, key);
  }

  static #readAt(facade: ScopeFacade, path: string[], key?: string, receipt?: OperandRead) {
    facade.refuseIfAttemptEnded(key === undefined ? path.join('.') || '*' : [...path, key].join('.'));
    const value =
      receipt && key !== undefined
        ? readOperand(facade._stageContext, key, receipt)
        : facade._stageContext.getValue(path, key);

    // RFC-003 D2: remember tracked keys so later SILENT reads of the same
    // key count as shadowed (edge already captured) instead of untracked.
    // Only a whole top-level value shadows a later silent read of that value.
    // Reading one nested field must not claim to have observed its siblings.
    if (path.length === 0 && key !== undefined) facade._trackedReadKeys.add(key);
    else if (path.length === 1 && key === undefined) facade._trackedReadKeys.add(path[0]!);

    if (facade._hasRecorders()) {
      // A whole-state read (no key) is served with every redacted key inside
      // it scrubbed; a keyed read is served under the key's verdict.
      const wholeState = path.length === 0 && key === undefined;
      const verdict = wholeState
        ? CLEAR
        : key === undefined
        ? facade.rule.verdict(path)
        : facade.rule.verdictAt(path, key);
      const recorderValue = wholeState ? facade.rule.retainRecord(value) : RedactionRule.apply(verdict, value);
      const eventKey = path.length === 0 ? key : (key === undefined ? path : [...path, key]).join('.');

      facade._invokeHook('onRead', {
        ...stageEvent(facade._stageName, facade._stageContext),
        key: eventKey,
        value: recorderValue,
        redacted: verdict.kind !== 'clear' || undefined,
      });
    }

    return value;
  }

  setValue(key: string, value: unknown, shouldRedact?: boolean, description?: string) {
    return this.setValueAt([], key, value, shouldRedact, description);
  }

  /** Path-aware writes share recording, redaction and lifetime policy with flat writes. */
  setValueAt(
    path: string[],
    key: string,
    value: unknown,
    shouldRedact?: boolean,
    description?: string,
    declared?: readonly DeclaredWrite[],
  ) {
    return ScopeFacade.#setAt(this, path, key, value, shouldRedact, description, declared);
  }

  static #setAt(
    facade: ScopeFacade,
    path: string[],
    key: string,
    value: unknown,
    shouldRedact?: boolean,
    description?: string,
    declared?: readonly DeclaredWrite[],
    proof?: Computation,
  ) {
    const eventKey = path.length === 0 ? key : [...path, key].join('.');
    assertNotReadonly(facade._readOnlyValues, path[0] ?? key, 'write');
    facade.assertLive(eventKey);

    // Dev-mode: warn if the value contains circular references.
    // Check AFTER assertNotReadonly — don't warn for writes that will be blocked.
    // Circular values work (terminal proxy handles them) but can produce
    // surprising behavior in narrative, JSON serialization, and snapshots.
    if (isDevMode() && value !== null && typeof value === 'object') {
      if (hasCircularReference(value)) {
        // eslint-disable-next-line no-console
        console.warn(
          `[footprint] Circular reference detected in setValue('${eventKey}'). ` +
            'Writes past the cycle depth will use terminal proxy tracking. ' +
            'Consider flattening the data structure.',
        );
      }
    }

    // The context is the ONE funnel: it decides the verdict (explicit flag,
    // policy key/pattern, per-run mark, or field-level scrub), stages the
    // write with the paths the log will scrub, and hands the verdict back so
    // recorders see the same decision the retained record holds.
    const verdict = proof
      ? stageComputation(facade._stageContext, key, value, proof)
      : facade._stageContext.setObject(path, key, value, shouldRedact, description, undefined, declared);

    if (facade._hasRecorders()) {
      facade._invokeHook('onWrite', {
        ...stageEvent(facade._stageName, facade._stageContext),
        key: eventKey,
        value: RedactionRule.apply(verdict, value),
        operation: 'set',
        redacted: verdict.kind !== 'clear' || undefined,
      });
    }
  }

  updateValue(key: string, value: unknown, description?: string) {
    return this.updateValueAt([], key, value, description);
  }

  /** Path-aware merges use the same write funnel as replacements. */
  updateValueAt(path: string[], key: string, value: unknown, description?: string) {
    const eventKey = path.length === 0 ? key : [...path, key].join('.');
    assertNotReadonly(this._readOnlyValues, path[0] ?? key, 'write');
    this.assertLive(eventKey);

    // Dev-mode: same circular check as setValue (merge targets can be circular too)
    if (isDevMode() && value !== null && typeof value === 'object') {
      if (hasCircularReference(value)) {
        // eslint-disable-next-line no-console
        console.warn(
          `[footprint] Circular reference detected in updateValue('${eventKey}'). ` +
            'Consider flattening the data structure.',
        );
      }
    }

    const verdict = this._stageContext.updateObject(path, key, value, description);

    if (this._hasRecorders()) {
      this._invokeHook('onWrite', {
        ...stageEvent(this._stageName, this._stageContext),
        key: eventKey,
        value: RedactionRule.apply(verdict, value),
        operation: 'update',
        redacted: verdict.kind !== 'clear' || undefined,
      });
    }
  }

  deleteValue(key: string, description?: string) {
    assertNotReadonly(this._readOnlyValues, key, 'delete');
    this.assertLive(key);

    // Deleting a key clears its per-call redaction mark (the context's
    // funnel does that); a policy verdict on the key survives.
    this._stageContext.setObject([], key, undefined, false, description ?? `deleted ${key}`, 'delete');

    if (this._hasRecorders()) {
      this._invokeHook('onWrite', {
        ...stageEvent(this._stageName, this._stageContext),
        key,
        value: undefined,
        operation: 'delete',
      });
    }
  }

  /** @internal */
  setGlobal(key: string, value: unknown, description?: string) {
    this.assertLive(key);
    return this._stageContext.setGlobal?.(key, value, description);
  }

  /** @internal */
  getGlobal(key: string) {
    return this.readGlobalValue(key);
  }

  /** @internal */
  setObjectInRoot(key: string, value: unknown) {
    this.assertLive(key);
    return this._stageContext.setRoot?.(key, value);
  }

  // ── Read-only + misc ─────────────────────────────────────────────────────

  /**
   * Returns the readonly input values passed to this pipeline, cast to `T`.
   * Ordinary mutable records/arrays are copied and frozen, not frozen in place.
   * Opaque capabilities and explicitly frozen wrappers remain borrowed/live;
   * see `protection/readonlyInput.ts · createFrozenArgs` for the ownership rule.
   * Cached at construction time for zero-allocation repeated access.
   *
   * ```typescript
   * const { applicantName, income } = scope.getArgs<{ applicantName: string; income: number }>();
   * ```
   *
   * RFC-003 D2: args are untracked BY DESIGN, so calling this (with actual
   * input present) marks the stage's commit with `untrackedSources: ['args']`
   * — telling causal-slice consumers the backward slice may be incomplete
   * here. An empty-args read carries no information and is not flagged.
   */
  getArgs<T = Record<string, unknown>>(): T {
    this.refuseIfAttemptEnded('$args');
    if (this._hasArgs) {
      this._stageContext.markUntrackedSource('args');
      // An object under a selected name in the input keeps its rule wherever the stage writes it.
      this._stageContext.noteInputRead(this._frozenArgs, this._readOnlyValues);
    }
    return this._frozenArgs as T;
  }

  /**
   * Returns the execution environment — read-only infrastructure values
   * that propagate through nested executors (like `process.env` for flowcharts).
   *
   * Contains: signal (abort — the run's one effective signal), timeoutMs, traceId, operationId, traceparent,
   * deadline (epoch ms) — the run's env as admitted (`attempt/correlation.ts · admitRunEnv`: one own-field
   * snapshot; `traceparent` is the canonical header the run's correlation carries, never the received bytes), then
   * armed (`runner/deadline.ts · armRun`). Frozen at construction time. Inherited by subflows automatically.
   *
   * ```typescript
   * const { signal, traceId } = scope.getEnv();
   * ```
   *
   * RFC-003 D2: env is untracked BY DESIGN, so calling this (with a
   * non-empty environment) marks the stage's commit with
   * `untrackedSources: ['env']` — see {@link getArgs}.
   */
  getEnv(): Readonly<ExecutionEnv> {
    this.refuseIfAttemptEnded('$env');
    if (this._hasEnv) this._stageContext.markUntrackedSource('env');
    return this._executionEnv;
  }

  /** @internal */
  getPipelineId() {
    return this._stageContext.runId;
  }

  // ── Internal ─────────────────────────────────────────────────────────────

  private _hasRecorders(): boolean {
    return this._recorders.length > 0 || hasComponentRecorders(this._producer);
  }

  private _invokeHook<K extends ScopeHookName>(hook: K, event: HookPayload<K>): void {
    // The one per-recorder loop (`recorder/hooks.ts · fire`) — the SAME invoke primitive the
    // deferred tier uses at delivery time, so the inline and deferred paths cannot drift.
    fire(
      componentRecorders(this._producer, this._recorders),
      hook,
      this._correlated(event as object) as HookPayload<K>,
      this._routeFailure,
    );
  }

  /** The event as fired: unchanged without a correlation, else with the run's correlation as its last key. */
  private _correlated<E extends object>(event: E): E {
    return this._correlation === undefined ? event : { ...event, correlation: this._correlation };
  }

  /**
   * The scope channel's isolation: a recorder's throw becomes an `onError` on every recorder
   * (stamped with this stage), and a throw from `onError` itself is dropped.
   */
  private readonly _routeFailure: HookFailure = (error, _recorder, hook) => {
    if (hook === 'onError') return;
    this._invokeHook(
      'onError',
      recorderFailureEvent(
        {
          stageName: this._stageName,
          stageId: this._stageContext.stageId,
          runtimeStageId: this._stageContext.runtimeStageId,
          pipelineId: this._stageContext.runId,
        },
        error,
        hook,
      ),
    );
  };
}

/** The signal of a stage outside the runner in a run with no signal: one that never aborts, shared. */
const NEVER_ABORTED: AbortSignal = new AbortController().signal;
