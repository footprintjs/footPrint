/** What one `addRetryLoop` asked for, checked once at build. */
import { touchesProblem } from '../../attempt/effect.js';
import { retryPolicyProblem } from '../../attempt/policy.js';
import type { RetryLoopCall } from '../../attempt/retryLoopTypes.js';
import type { AttemptContext, AttemptEffect, IdempotencyKeyContext, RetryPolicy } from '../../attempt/types.js';

export interface RetryLoopContext extends AttemptContext {
  readonly retryLoop: RetryLoopCall;
}

export interface RetryLoopOptions<TScope = any, TValue = unknown> {
  readonly touches: string;
  readonly idempotencyKey: (context: IdempotencyKeyContext) => string;
  readonly retry: RetryPolicy;
  readonly attempt: (scope: TScope, context: RetryLoopContext) => TValue | Promise<TValue>;
  /** 'none' must authoritatively establish that the operation was not applied; an empty search is not enough. */
  readonly reconcile: (scope: TScope, context: RetryLoopContext) => AttemptEffect | Promise<AttemptEffect>;
  readonly into?: string;
  readonly onStop?: 'throw' | 'continue';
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
