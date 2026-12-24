/**
 * StageRunner — Executes individual stage functions.
 *
 * Responsibilities:
 * - Create scope via ScopeFactory for each stage
 * - Apply scope protection (createProtectedScope) to intercept direct assignments
 * - Handle streaming stages (onStart, onToken, onEnd lifecycle)
 * - Sync+async safety: only await real Promises (instanceof check)
 */
import { interruptProblem } from '../../attempt/effect.js';
import type { AttemptContext } from '../../attempt/types.js';
import type { NativeInvocationObservation } from '../../capture/nativeExtent/collector.js';
import type { NativeFailureState, SelectedNativeFailure } from '../../errors/terminalFailure.js';
import { stageRunFrameFor } from '../../memory/RunFrame.js';
import type { StageContext } from '../../memory/StageContext.js';
import { prepareErrorSources } from '../../memory/stageErrorRetention/index.js';
import { isInterruptSignal } from '../../pause/interrupt.js';
import { questionAfterBreak, questionAfterRefusal } from '../../pause/refusedQuestion.js';
import { isPauseResult, isPauseSignal, PauseSignal } from '../../pause/types.js';
import { bindComponentScope } from '../../recorder/ComponentRunControl.js';
import { createProtectedScope } from '../../scope/protection/createProtectedScope.js';
import { requireScopeRuntime } from '../../scope/runtime.js';
import type { StageNode } from '../graph/StageNode.js';
import { type StopCallback, nativeStopPort } from '../nativeStopPort.js';
import { terminalLegs } from '../terminalDispositionPort.js';
import type { HandlerDeps, StageFunction, StreamCallback } from '../types.js';
import { hearRefusals } from './refusedAnswer.js';
import { servedPause } from './servedPause.js';
import { stopReason, stopSignalOf } from './stopSignal.js';

export class StageRunner<TOut = any, TScope = any> {
  /** The executions whose stage called `$break`, in any of its attempts. Such a stage may not ask a question. */
  private readonly broken = new WeakSet<StageContext>();

  constructor(private readonly deps: HandlerDeps<TOut, TScope>) {}

  /**
   * Run one stage function. `attempt` is the attempt runner's (P1b) — present when the stage runs under a retry
   * policy, a `timeoutMs` or a run deadline: the scope hands it out (`$attempt()`) and is fenced to it, and the
   * race below is against ITS signal (the run's, composed with the attempt's cap). Without one, the race is
   * against the run's signal, as it always was.
   */
  async run(
    node: StageNode<TOut, TScope>,
    stageFunc: StageFunction<TOut, TScope>,
    context: StageContext,
    breakFn: () => void,
    attempt?: AttemptContext,
  ): Promise<TOut> {
    const refusals = this.deps.resume?.refusal;
    // An earlier attempt was given up, and refused the answer after that.
    const alreadyRefused = refusals?.of(context);
    if (alreadyRefused) throw alreadyRefused;
    const invokeErrorSources = prepareErrorSources(context, this.deps.readOnlyContext, () => context.taintedReads);
    // Before the scope exists: the facade reads its attempt (and the run's signal) at construction.
    const signal = stopSignalOf(context, this.deps.signal);
    context.useAttempt(attempt, signal);
    // The attempt's signal when it can abort (the run has a signal, or the attempt has a cap); else none — a race
    // against a signal that never aborts would add a microtask per attempt and reorder parallel siblings.
    const raceSignal = attempt && (signal !== undefined || attempt.timeoutMs !== undefined) ? attempt.signal : signal;

    // Create scope via ScopeFactory — each stage gets its own scope instance
    const rawScope = this.deps.scopeFactory(context, node.name, this.deps.readOnlyContext, this.deps.executionEnv);
    const runtime = requireScopeRuntime(rawScope);

    // Wrap scope with protection to intercept direct property assignments.
    // Providers declare whether their own assignment traps already manage writes.
    const scope = runtime.handlesAssignments
      ? rawScope
      : (createProtectedScope(rawScope as object, {
          mode: this.deps.scopeProtectionMode,
          stageName: node.name,
        }) as TScope);

    const frame = stageRunFrameFor(context);
    bindComponentScope(frame, scope);
    hearRefusals(this.deps, context, rawScope, scope);

    // Set up streaming callback if this is a streaming stage
    let streamCallback: StreamCallback | undefined;
    let accumulatedText = '';

    if (node.isStreaming) {
      const streamId = node.streamId ?? node.name;
      streamCallback = (token: string) => {
        accumulatedText += token;
        this.deps.streamHandlers?.onToken?.(streamId, token);
      };
      this.deps.streamHandlers?.onStart?.(streamId);
    }

    const end: StopCallback =
      (frame && nativeStopPort?.attempt(frame, node, stageFunc, context, attempt?.attempt ?? 1, breakFn)) ?? breakFn;
    // Seen here, where every stage function runs, so it counts whoever made `breakFn`: a decider makes its own.
    const stop: StopCallback = (reason) => {
      this.broken.add(context);
      end(reason);
    };
    runtime.setBreak?.(stop);

    // Notify recorders of stage start (if scope supports it)
    runtime.target.notifyStageStart?.();

    // ── Execute the stage function ──
    //
    // THE stage boundary for `interrupt()` (design: docs/design/execution-control.md
    // D3). Every stage function in the engine funnels through this one call —
    // linear stages, decider and selector stages (their handlers are handed
    // `executeStage`), fork children, subflow bodies — so converting here is
    // what makes `interrupt()` work in ALL of them. Catching it in a traverser
    // phase instead would have left decider/selector stages silently unable to
    // interrupt.
    //
    // The conversion is deliberately total: an InterruptSignal becomes the
    // library's existing PauseSignal, stamped with the node id the free
    // function could not know and with `pausedBy: 'interrupt'` so resume()
    // re-enters the stage from its top. Everything downstream — commit-then-
    // rethrow, onPause, subflow scope capture, invoker stamping, the one
    // detached checkpoint clone — is the shipped pause machinery, untouched.
    //
    // `notifyStageEnd` deliberately does NOT fire on this path: the stage
    // function did not return, exactly like the error path below it. (The
    // pausable-handler path further down DOES fire it — there the function
    // returned normally and the engine turned its value into a pause.)
    let result: TOut;
    let observation: NativeInvocationObservation | undefined;
    let invocation: Extract<SelectedNativeFailure, { kind: 'invocation' }> | undefined;
    let raced = false;
    try {
      context.beginSourceInvocation(attempt);
      observation = context.captureExtent?.begin();
      if (context.captureClosureTracking) invocation = context.beginClosureInvocation(attempt);
      invokeErrorSources();
      if (frame) terminalLegs.get(frame.runtime)?.attempt(context, scope as object, attempt);
      const output = stageFunc(scope, stop, streamCallback);

      // Sync+async safety: only await real Promises to avoid thenable assimilation
      if (output instanceof Promise) {
        // Race against the attempt's signal (or the run's) if there is one
        if (raceSignal) {
          raced = true;
          result = (await raceAbort(
            output,
            raceSignal,
            observation,
            invocation && invocationFailureObserver(context.failureState, invocation),
          )) as TOut;
        } else {
          result = (await output) as TOut;
          observation?.settle();
        }
      } else {
        result = output as TOut;
        observation?.settle();
      }
    } catch (thrown: unknown) {
      context.endDeclaredAttemptInvocation();
      // The abort race may have ended only our wait. Its existing Promise handlers observe the original answer.
      if (!raced) observation?.settle();
      // Whatever else it threw then, a question included: a step that refused its answer fails with that.
      const error = refusals?.of(context) ?? thrown;
      const paused = isPauseSignal(error);
      if (paused || isInterruptSignal(error)) this.checkMayAsk(node, context);
      if (isInterruptSignal(error)) {
        // A keyless touching stage — or one that made a keyless touching call — may not be re-run by a resume (P3): its
        // interrupt fails the stage instead.
        const refusal =
          interruptProblem(node.touches) ??
          (context.hasKeylessEffect
            ? 'made a touching $call with no idempotencyKey, and a resume after interrupt() re-runs the stage from ' +
              'its top — the call would be sent again without a key. Give the call a key, or interrupt before it.'
            : undefined);
        if (refusal !== undefined) throw new Error(`[footprint] stage '${node.id}' ${refusal}`);
        runtime.target.notifyPause?.(servedPause(context, error.payload));
        const pause = new PauseSignal(error.payload, node.id, 'interrupt');
        pause.answeredQuestions = error.answeredQuestions ?? [];
        throw stampedPause(pause, context, attempt);
      }
      if (paused && error instanceof PauseSignal) stampedPause(error, context, attempt);
      // Raced rejections are observed only by the existing source-Promise handler, never from the wait's error.
      if (invocation && !paused && !raced) context.failureState.observeInvocationFailure(error, invocation);
      throw error;
    }
    context.endDeclaredAttemptInvocation();

    // It caught its own refusal, or a rule of `decide()` or a retry loop did. It failed all the same.
    const refused = refusals?.of(context);
    if (refused) throw refused;

    // Notify recorders of stage end (if scope supports it)
    runtime.target.notifyStageEnd?.();

    // Call onEnd lifecycle hook for streaming stages
    if (node.isStreaming) {
      const streamId = node.streamId ?? node.name;
      this.deps.streamHandlers?.onEnd?.(streamId, accumulatedText);
    }

    // ── Pause detection ──
    // Pausable stages: any non-void return = pause with that data.
    // Also supports explicit pause({ ... }) for backward compat.
    if (node.isPausable && result !== undefined) {
      this.checkMayAsk(node, context);
      const pauseData = isPauseResult(result) ? (result as any).data : result;
      // Notify scope recorders before throwing
      runtime.target.notifyPause?.(servedPause(context, pauseData));
      throw stampedPause(new PauseSignal(pauseData, node.id), context, attempt);
    }

    return result;
  }

  /** Before anybody is told of the question: a step may not ask after its `$break`, or once an answer was refused. */
  private checkMayAsk(node: StageNode<TOut, TScope>, context: StageContext): void {
    if (this.broken.has(context)) throw questionAfterBreak(node.id);
    if (this.deps.resume?.refusal.first) throw questionAfterRefusal(node.id);
  }
}

/**
 * Record WHICH execution paused on the signal (first stamp wins) — the stage
 * boundary is the one place that knows its runtimeStageId (the run is added
 * when the checkpoint is built — `PauseSignal · completeExecution`); the
 * checkpoint carries it so a resume can link to the paused execution
 * (`TraversalContext.resumedFrom`). Synchronous on purpose: an extra await
 * here would reorder parallel siblings' microtasks.
 */
function stampedPause(signal: PauseSignal, context: StageContext, attempt?: AttemptContext): PauseSignal {
  signal.stampExecution(context.runtimeStageId);
  // A touching stage's key rides the checkpoint (P3): its resume runs under the same key.
  signal.stampIdempotencyKey(attempt?.idempotencyKey);
  return signal;
}

/** Race a promise against an AbortSignal. Rejects with the signal's reason on abort. */
export function raceAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  observation?: NativeInvocationObservation,
  observeRejection?: (error: unknown) => void,
): Promise<T> {
  if (signal.aborted) {
    observeRejection = undefined;
    // The stage's own promise is abandoned: observe its rejection, so it never surfaces as an unhandled one.
    // Preserve the existing catch dispatch/reaction; fulfillment has no callback to observe on this path.
    observation?.abandon();
    promise.catch(() => {
      observation?.settle();
    });
    return Promise.reject(stopReason(signal));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      observeRejection = undefined;
      observation?.abandon();
      reject(stopReason(signal));
    };
    try {
      signal.addEventListener('abort', onAbort, { once: true });
      promise.then(
        (val) => {
          observeRejection = undefined;
          observation?.settle();
          signal.removeEventListener('abort', onAbort);
          resolve(val);
        },
        (err) => {
          const observe = observeRejection;
          observeRejection = undefined;
          observation?.settle();
          observe?.(err);
          signal.removeEventListener('abort', onAbort);
          reject(err);
        },
      );
    } catch (error) {
      observeRejection = undefined;
      throw error;
    }
  });
}

/** Captures no frame, scope, stage function or heap; the race releases it on abandonment or settlement. */
function invocationFailureObserver(
  state: NativeFailureState,
  invocation: Extract<SelectedNativeFailure, { kind: 'invocation' }>,
): (error: unknown) => void {
  return (error) => {
    // Native bookkeeping must not replace the original rejection if instrumentation itself cannot retain it.
    try {
      state.observeInvocationFailure(error, invocation);
    } catch {
      /* Leave stronger ownership unknown. */
    }
  };
}
