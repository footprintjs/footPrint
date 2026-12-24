/** What one `addRetryLoop` asked for, checked once at build. */
import { touchesProblem } from '../../attempt/effect.js';
import { retryPolicyProblem } from '../../attempt/policy.js';
import type { RetryLoopCall } from '../../attempt/retryLoopTypes.js';
import type { AttemptContext, AttemptEffect, IdempotencyKeyContext, RetryPolicy } from '../../attempt/types.js';

export interface RetryLoopContext extends AttemptContext {
  readonly retryLoop: RetryLoopCall;
}

export interface RetryLoopOptions<TScope = any, TValue = unknown> {
  /** The name of the outside system. */
  readonly touches: string;
  /** Makes the one key that all tries share. */
  readonly idempotencyKey: (context: IdempotencyKeyContext) => string;
  /** How often to try, and how long to wait, as for `retry()`. */
  readonly retry: RetryPolicy;
  /** Makes the call to the outside system. */
  readonly attempt: (scope: TScope, context: RetryLoopContext) => TValue | Promise<TValue>;
  /**
   * Finds out what a failed try did outside: `'applied'`, `'none'` or `'unknown'`.
   *
   * 'none' must authoritatively establish that the operation was not applied; an empty search is not enough.
   */
  readonly reconcile: (scope: TScope, context: RetryLoopContext) => AttemptEffect | Promise<AttemptEffect>;
  /** The key in the state for the record of the loop. The answer is its `value`. Without it, that is the `id`. */
  readonly into?: string;
  /**
   * What to do when the loop ends without success: `'throw'` ends the run, `'continue'` goes on. Without it, `'throw'`.
   *
   * It can end with tries left, for example when `retryOn` says no, or when nobody knows what a failed try did outside.
   */
  readonly onStop?: 'throw' | 'continue';
  /**
   * `'sleep'` waits inside the run. `'pause'` stops the run, so that you can resume it later. Without it, `'sleep'`.
   */
  readonly wait?: 'sleep' | 'pause';
}

/** The options with their defaults, and the id the loop's nodes are named after. */
export type RetryLoopPlan<TScope> = Readonly<Required<RetryLoopOptions<TScope>>> & { readonly id: string };

export const isObject = (value: unknown): value is object => value !== null && typeof value === 'object';
export const isEffect = (value: unknown): value is AttemptEffect =>
  value === 'none' || value === 'unknown' || value === 'applied';

export const fail = (field: string): never => {
  throw new TypeError(`addRetryLoop: invalid ${field}`);
};

/** Copies the named options once: no field the caller adds is kept, and no policy callback is called at build. */
export function planOf<TScope>(id: string, supplied: RetryLoopOptions<TScope>): RetryLoopPlan<TScope> {
  if (!isObject(supplied)) fail('options');
  const {
    touches,
    idempotencyKey,
    retry: given,
    attempt,
    reconcile,
    into = id,
    onStop = 'throw',
    wait = 'sleep',
  } = supplied;
  if (!isObject(given)) fail('retry');
  const { attempts, timeoutMs, backoffMs, maxBackoffMs, retryOn } = given;
  const retry: RetryPolicy = Object.freeze({ attempts, timeoutMs, backoffMs, maxBackoffMs, retryOn });
  if (retryPolicyProblem(retry) || !Number.isSafeInteger(attempts)) fail('retry policy');
  if (touchesProblem({ system: touches, idempotencyKey }, retry) || typeof idempotencyKey !== 'function')
    fail('key rule or system');
  if (typeof attempt !== 'function' || typeof reconcile !== 'function') fail('attempt or reconciliation callback');
  if (
    typeof into !== 'string' ||
    !into ||
    into.startsWith('$') ||
    ['__proto__', 'constructor', 'prototype'].includes(into)
  )
    fail('state key');
  if (onStop !== 'throw' && onStop !== 'continue') fail('onStop');
  if (wait !== 'sleep' && wait !== 'pause') fail('wait');
  return { id, touches, idempotencyKey, retry, attempt, reconcile, into, onStop, wait };
}
