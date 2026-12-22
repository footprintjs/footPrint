/** The stage functions of the loop's nodes: attempt → reconcile → decide → wait or stop. */
import { decideAttempt, retryRules } from '../../attempt/decision.js';
import { UnknownEffectError } from '../../attempt/errors.js';
import { cappedWaitMs } from '../../attempt/policy.js';
import { resolveBackoffMs, sleep } from '../../attempt/runner.js';
import type { AttemptInputs } from '../../attempt/types.js';
import type { DecisionEvidence } from '../../decide/types.js';
import { DECISION_RESULT } from '../../decide/types.js';
import { interrupt } from '../../pause/interrupt.js';
import { callOutside, hostOf, readState } from './host.js';
import { type RetryLoopPlan, isEffect } from './plan.js';
import { type RetryLoopState, freshPass } from './state.js';

/** Runs the app's `attempt` once and writes down how it went. */
export const attemptStep =
  <TScope>(plan: RetryLoopPlan<TScope>) =>
  async (scope: TScope): Promise<void> => {
    const host = hostOf(scope);
    const previous = readState(plan, host);
    const state =
      previous && !previous.terminal
        ? freshPass(plan, previous, previous.attempt)
        : freshPass(plan, host.getAttempt(), 1);
    host.writeRetryLoopState(plan.into, state); // a pause re-runs from this committed operational key, never recomputes it
    const result = await callOutside(plan, scope, host, state, 'attempt', plan.attempt);
    const record = result.record;
    const failed = Object.hasOwn(result, 'error');
    const again =
      failed && state.attempt < plan.retry.attempts ? retryAfter(plan, state, result.error) : NO_RETRY_ASKED;
    host.writeRetryLoopState(plan.into, {
      ...state,
      outcome: record?.outcome ?? (failed ? 'failed' : 'ok'),
      effect: record?.effect ?? (failed ? 'unknown' : 'applied'),
      category: record?.category,
      ...(failed ? { error: host.serveRetryLoopError(result.error) } : { value: result.value }),
      ...again,
    });
  };

type RetryAnswer = Pick<RetryLoopState, 'retryOn' | 'retryOnThrew' | 'delayMs'>;
const NO_RETRY_ASKED: RetryAnswer = { retryOn: true, delayMs: 0 };

/** Does the policy allow another pass after `error`, and after how long? A `retryOn` that throws says no. */
function retryAfter(plan: RetryLoopPlan<any>, state: RetryLoopState, error: unknown): RetryAnswer {
  const { retryOn, backoffMs, maxBackoffMs } = plan.retry;
  const original = error instanceof UnknownEffectError ? error.cause : error;
  if (retryOn) {
    try {
      if (retryOn(original) !== true) return { retryOn: false, delayMs: 0 };
    } catch {
      return { retryOn: false, retryOnThrew: true, delayMs: 0 };
    }
  }
  return {
    retryOn: true,
    delayMs: cappedWaitMs(resolveBackoffMs(backoffMs, state.attempt, original), maxBackoffMs),
  };
}

/** Asks the app what an attempt with an unknown effect did. */
export const reconcileStep = <TScope>(plan: RetryLoopPlan<TScope>) => {
  const { reconcile } = plan; // called bare, like every callback of the app: the plan is not its `this`
  return async (scope: TScope): Promise<void> => {
    const host = hostOf(scope);
    const state = readState(plan, host) as RetryLoopState;
    if (state.effect !== 'unknown') return;
    // A host can refuse a call before dispatch. Only the callback can attest that a lookup began.
    let reconciled = false;
    const result = await callOutside(plan, scope, host, state, 'reconcile', (current, context) => {
      reconciled = true;
      return reconcile(current, context);
    });
    const value = reconciled && Object.hasOwn(result, 'value') ? result.value : undefined;
    const valid = isEffect(value);
    host.writeRetryLoopState(plan.into, {
      ...state,
      effect: valid ? value : 'unknown',
      reconciled,
      ...(Object.hasOwn(result, 'error')
        ? { error: host.serveRetryLoopError(result.error) }
        : !valid
        ? { error: { name: 'TypeError', message: 'retry loop: invalid reconciliation outcome' } }
        : {}),
    });
  };
};

/** Asks the shared rule table whether to go round again, and puts the answer on the record. */
export const decideStep = <TScope>(plan: RetryLoopPlan<TScope>) => {
  const { id, into, retry } = plan;
  return (scope: TScope) => {
    const host = hostOf(scope);
    const state = readState(plan, host) as RetryLoopState;
    const context = host.getAttempt();
    const left = context.timeLeftMs();
    const inputs: AttemptInputs = {
      outcome: state.effect === 'applied' ? 'ok' : state.outcome ?? 'failed',
      category: state.category,
      aborted: context.signal.aborted,
      attempt: state.attempt,
      of: retry.attempts,
      timeLeftMs: left,
      delayMs: state.delayMs,
      timeLeftAfterWaitMs: left - state.delayMs,
      retryOn: state.retryOn && state.effect !== 'unknown',
      keyPresent: true,
    };
    const decision = decideAttempt(retryRules(retry), (key) => inputs[key as keyof AttemptInputs]);
    const evidence: DecisionEvidence = {
      ...decision.evidence,
      retryLoop: Object.freeze({
        id,
        series: state.series,
        attempt: state.attempt,
        of: retry.attempts,
        effect: state.effect,
        reconciled: state.reconciled,
        next: decision.next,
        reason: decision.reason,
      }),
    };
    host.writeRetryLoopState(into, { ...state, decision: evidence, terminal: decision.next !== 'retry' });
    return { branch: `${id}-${decision.next}`, [DECISION_RESULT]: true, evidence };
  };
};

/**
 * Waits, then starts the next pass. With `wait: 'pause'` it asks instead of sleeping: its own stage resumes, and sleeps
 * what is left, before the loop goes back.
 */
export const waitStep = <TScope>(plan: RetryLoopPlan<TScope>) => {
  const { id, into } = plan;
  const sleeps = async (scope: TScope): Promise<void> => {
    const host = hostOf(scope);
    const state = readState(plan, host) as RetryLoopState;
    const delay = state.resumeAt === undefined ? state.delayMs : Math.max(0, state.resumeAt - Date.now());
    const signal = host.getAttempt().signal;
    await sleep(delay, signal);
    if (signal.aborted) throw signal.reason ?? new Error('retry loop aborted');
    host.writeRetryLoopState(into, freshPass(plan, state, state.attempt + 1));
  };
  if (plan.wait === 'sleep') return sleeps;
  return async (scope: TScope): Promise<void> => {
    const host = hostOf(scope);
    const state = readState(plan, host) as RetryLoopState;
    if (state.resumeAt === undefined)
      host.writeRetryLoopState(into, { ...state, resumeAt: Date.now() + state.delayMs });
    interrupt(scope, {
      reason: `Retry ${id}`,
      expects: { resumeAt: (readState(plan, host) as RetryLoopState).resumeAt },
    });
    await sleeps(scope);
  };
};

/** Ends the loop without a success: throws what the last pass left, or goes on with `onStop: 'continue'`. */
export const stopStep =
  <TScope>(plan: RetryLoopPlan<TScope>) =>
  (scope: TScope): void => {
    if (plan.onStop === 'continue') return;
    const host = hostOf(scope);
    const state = readState(plan, host) as RetryLoopState;
    const cause = Object.assign(new Error(state.error?.message ?? 'retry loop stopped'), {
      name: state.error?.name ?? 'Error',
      ...(state.error?.code ? { code: state.error.code } : {}),
    });
    if (state.effect !== 'unknown') throw cause;
    throw new UnknownEffectError({
      system: plan.touches,
      idempotencyKey: host.serveRetryLoopKey(state.idempotencyKey),
      attempts: state.attempt,
      cause,
    });
  };
