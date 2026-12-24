/** The loop's side of a scope: its state under `into`, and its two calls to the outside. */
import { MAX_NAME_LENGTH } from '../../attempt/name.js';
import { registerRetryLoopCall } from '../../attempt/retryLoopContext.js';
import type { RetryLoopCall } from '../../attempt/retryLoopTypes.js';
import type { AttemptContext, AttemptError, AttemptRecord, CallOptions, RetryPolicy } from '../../attempt/types.js';
import { isInterruptSignal } from '../../pause/interrupt.js';
import { isRefusal } from '../../pause/refusedQuestion.js';
import { isPauseSignal } from '../../pause/types.js';
import { requireScopeRuntime } from '../../scope/runtime.js';
import { type RetryLoopContext, type RetryLoopPlan, fail } from './plan.js';
import { type RetryLoopState, checkedState } from './state.js';

export interface Host {
  getValue(key: string): unknown;
  getAttempt(): AttemptContext;
  call<T>(
    target: string,
    fn: (context: AttemptContext) => T | Promise<T>,
    policy: RetryPolicy,
    options?: CallOptions,
  ): Promise<T>;
  writeRetryLoopState(key: string, state: RetryLoopState): void;
  serveRetryLoopKey(key: string): string;
  serveRetryLoopError(error: unknown): AttemptError;
}

export function hostOf(scope: unknown): Host {
  const host = requireScopeRuntime(scope).target as unknown as Host;
  if (typeof host.writeRetryLoopState !== 'function') fail('scope capability (use a registered ScopeFacade target)');
  return host;
}

export const readState = (plan: RetryLoopPlan<any>, host: Host): RetryLoopState | undefined =>
  checkedState(plan, host.getValue(plan.into));

/** What a call gave: its value, or the error it threw, and the record the runner made of it. */
export interface CallResult<T> {
  readonly value?: T;
  readonly error?: unknown;
  readonly record?: AttemptRecord;
}

/** One call of the app's `attempt` or `reconcile`, as one recorded try. A pause and a refusal pass through. */
export async function callOutside<TScope, T>(
  plan: RetryLoopPlan<TScope>,
  scope: TScope,
  host: Host,
  state: RetryLoopState,
  phase: RetryLoopCall['phase'],
  fn: (scope: TScope, context: RetryLoopContext) => T | Promise<T>,
): Promise<CallResult<T>> {
  const { id, touches, retry } = plan;
  const { series, attempt, idempotencyKey } = state;
  let record: AttemptRecord | undefined;
  const logical: RetryLoopCall = Object.freeze({ id, series, attempt, of: retry.attempts, phase });
  const clear = registerRetryLoopCall(host, {
    identity: logical,
    record: (entry) => {
      record = entry;
    },
  });
  try {
    const value = await host.call(
      phase === 'attempt' ? touches : reconcileTarget(touches),
      (context) => fn(scope, Object.freeze({ ...context, idempotencyKey, retryLoop: logical })),
      { attempts: 1, ...(retry.timeoutMs === undefined ? {} : { timeoutMs: retry.timeoutMs }) },
      phase === 'attempt' ? { touches, idempotencyKey } : undefined,
    );
    return { value, record };
  } catch (error) {
    if (isPauseSignal(error) || isInterruptSignal(error) || isRefusal(error)) throw error;
    return { error, record };
  } finally {
    clear();
  }
}

/**
 * The lookup's own name, when it fits. A longer system name is kept whole instead: the recorded `retryLoop.phase` tells
 * a lookup from the operation in either case.
 */
function reconcileTarget(system: string): string {
  const target = `${system}.reconcile`;
  return target.length > MAX_NAME_LENGTH ? system : target;
}
