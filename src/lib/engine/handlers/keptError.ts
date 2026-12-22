/**
 * keptError — the engine's half of `catchError`: which failures a step keeps, how the error is stored, and when it is
 * taken away again.
 *
 * The stored error is one more write of the step that failed. It is staged on the step's own frame, before the commit
 * that lands the rest of what the step wrote. So the record names its writer, a resume carries it, and a walk back
 * from the branch it led to ends at the failure.
 *
 * What ends the run is never kept: a pause, a stop (cancelled, out of time, or a sibling failed in a `failFast`
 * fan-out), and the depth cap. Nor is a question asked where nobody can be asked, as in a mapper: kept, it would pass
 * for a failure and the run would go on without an answer. Nor is a step whose own writes cannot be stored: that commit
 * throws past this file.
 *
 * Steps may share a key, so an error says which step kept it (`caughtBy`), and only that step takes it away.
 */
import { stageIdOf } from 'foottrace';

import { terminalCategory } from '../../attempt/category.js';
import type { CaughtError } from '../../errors/caughtError.js';
import { extractErrorInfo, thrownText } from '../../errors/errorInfo.js';
import type { StageContext } from '../../memory/StageContext.js';
import { isInterruptSignal } from '../../pause/interrupt.js';
import { isPauseSignal } from '../../pause/types.js';
import type { TraversalContext } from '../narrative/types.js';
import type { HandlerDeps } from '../types.js';
import { servedStageError } from './stageError.js';
import { stopSignalOf } from './stopSignal.js';
import { isTraversalDepthError } from './TraversalDepthError.js';

/** The engine's own refusals to ask a question, which no step on the way up may keep. */
const refusals = new WeakSet<object>();

/** Marks `refusal` as an answer to a question asked where nobody can be asked. No `catchError` keeps it. */
export function neverKept<E extends Error>(refusal: E): E {
  refusals.add(refusal);
  return refusal;
}

/** Does the run go on after this step failed with `error`? `run` is the run's own stop signal. */
export function keepsError(context: StageContext, error: unknown, run: AbortSignal | undefined): boolean {
  if (context.catchError === undefined) return false;
  if (isPauseSignal(error) || isInterruptSignal(error) || isTraversalDepthError(error)) return false;
  if (refusals.has(error as object)) return false;
  return !stopSignalOf(context, run)?.aborted;
}

/** Stage the error under the step's `into`. The caller commits. Ask {@link keepsError} first. */
export function keepError(context: StageContext, error: unknown): void {
  const { message, name, code } = extractErrorInfo(error);
  const failure = context.failureState.known(error);
  const kept: CaughtError = {
    message: typeof message === 'string' ? message : thrownText(error),
    ...(typeof name === 'string' && { name }),
    ...(code !== undefined && { code }),
    category: failure?.category ?? terminalCategory(error),
    stageId: stageIdOf(failure?.stage?.runtimeStageId ?? context.runtimeStageId),
    caughtBy: stageIdOf(context.runtimeStageId),
  };
  // State holds the real text: a branch must not depend on what a redaction rule hides. When the rule hides any of it
  // from an observer, the key is hidden with it.
  context.setObject([], context.catchError!.into, kept, servedError(context, error).masked);
}

/**
 * The step did not fail: an error it kept in an earlier pass is no longer true. Another step's error stays, and so does
 * anything else that was put under the key. The caller commits. A mount asks this twice: before its `outputMapper`'s
 * result is merged in, and at its exit for a mount without one.
 */
export function dropKeptError(context: StageContext): void {
  const into = context.catchError?.into;
  if (into === undefined) return;
  const held = context.peek(into) as Partial<CaughtError> | null | undefined;
  if (held?.caughtBy !== stageIdOf(context.runtimeStageId)) return;
  context.setObject([], into, undefined, false, undefined, 'delete');
}

/**
 * The step kept a failure that the work below it (a sub-flow, a fan-out's branch) has already reported. Say where it
 * went and that the run goes on. After the commit.
 */
export function tellKeptError(
  deps: Pick<HandlerDeps, 'narrativeGenerator'>,
  stageName: string,
  context: StageContext,
  traversalContext: TraversalContext | undefined,
  error: unknown,
): void {
  const { served, masked } = servedError(context, error);
  const text = masked ? served.message : thrownText(error);
  deps.narrativeGenerator.onError(stageName, text, served, traversalContext, context.catchError!.into);
  context.failureState.release(error);
}

/** The error as an observer may see it, and whether the redaction rule hides any of it. */
function servedError(context: StageContext, error: unknown) {
  const served = servedStageError(context, error);
  return { served, masked: !Object.is(served.raw, error) };
}
