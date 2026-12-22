/** What the loop keeps in state between its steps, and the check of what a resume brings back. */
import { parseRuntimeStageId } from 'foottrace';

import { admitIdempotencyKey } from '../../attempt/effect.js';
import type { AttemptContext, AttemptEffect, AttemptError, AttemptRecord } from '../../attempt/types.js';
import type { DecisionEvidence } from '../../decide/types.js';
import { type RetryLoopPlan, fail, isEffect, isObject } from './plan.js';

/** Operational state stays real; normal state retention scrubs selected keys and every error is already served. */
export interface RetryLoopState<TValue = unknown> {
  readonly id: string;
  readonly series: string;
  readonly attempt: number;
  readonly of: number;
  readonly idempotencyKey: string;
  readonly effect: AttemptEffect;
  readonly reconciled: boolean;
  readonly outcome?: AttemptRecord['outcome'];
  readonly category?: AttemptRecord['category'];
  readonly error?: AttemptError;
  readonly value?: TValue;
  readonly delayMs: number;
  readonly retryOn: boolean;
  readonly retryOnThrew?: true;
  readonly decision?: DecisionEvidence;
  readonly terminal: boolean;
  readonly resumeAt?: number;
}

type Plan = RetryLoopPlan<any>;

/** The start of a pass. Only the operation's identity crosses from the pass before. */
export const freshPass = (
  { id, retry }: Plan,
  source: Pick<AttemptContext, 'series' | 'idempotencyKey'>,
  attempt: number,
): RetryLoopState => ({
  id,
  series: source.series,
  attempt,
  of: retry.attempts,
  idempotencyKey: source.idempotencyKey as string,
  effect: 'none',
  reconciled: false,
  delayMs: 0,
  retryOn: true,
  terminal: false,
});

/** The loop's state as this loop wrote it. Anything else under the key is refused. */
export function checkedState(plan: Plan, value: unknown): RetryLoopState | undefined {
  if (value === undefined) return undefined;
  if (!isObject(value)) fail('restored loop state');
  const state = value as RetryLoopState;
  checkError(state.error);
  if (state.resumeAt !== undefined && !Number.isFinite(state.resumeAt)) fail('restored wait time');
  if (!hasTheShape(plan, state)) fail('restored loop state');
  try {
    const parsed = parseRuntimeStageId(state.series);
    if (!/#\d+$/.test(state.series) || parsed.stageId !== plan.id) fail('restored loop series');
    admitIdempotencyKey('addRetryLoop', state.idempotencyKey);
  } catch {
    fail('restored loop series');
  }
  return state;
}

function checkError(error: AttemptError | undefined): void {
  if (error === undefined) return;
  if (
    !isObject(error) ||
    typeof error.message !== 'string' ||
    Object.keys(error).some((key) => !['message', 'name', 'code'].includes(key))
  )
    fail('restored loop error');
}

const hasTheShape = ({ id, retry }: Plan, state: RetryLoopState): boolean =>
  state.id === id &&
  state.of === retry.attempts &&
  Number.isInteger(state.attempt) &&
  state.attempt >= 1 &&
  state.attempt <= retry.attempts &&
  typeof state.idempotencyKey === 'string' &&
  state.idempotencyKey.trim() !== '' &&
  typeof state.series === 'string' &&
  typeof state.terminal === 'boolean' &&
  isEffect(state.effect) &&
  typeof state.reconciled === 'boolean' &&
  typeof state.retryOn === 'boolean' &&
  Number.isFinite(state.delayMs) &&
  state.delayMs >= 0;
