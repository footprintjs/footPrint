/**
 * refusedQuestion — a question that cannot be asked. Two kinds:
 *
 * - `interrupt()` where nobody can be asked: in a sub-flow's mapper, or in the `items` selector of a per-item step.
 *   There is no stage function for a resume to run again, so the answer would have nowhere to go.
 * - A question from a stage that also called `$break`. A pause would forget the break, because no checkpoint holds
 *   one, and the next stage would run after the answer. Ending quietly is no better: in a mounted chart or a branch
 *   `$break` ends only that part, so the stage after it would run without the answer.
 *
 * WHY it ends the run wherever it is asked: kept by a `catchError`, or left in its branch by a fan-out that goes on
 * without it, it would pass for an ordinary failure, and the run would finish as if nobody had asked anything. For the
 * same reason it is never retried, and never becomes the cause of an `UnknownEffectError` (`attempt/runner.ts`).
 */
import { isInterruptSignal } from './interrupt.js';

const refused = new WeakSet<object>();

/** What the step fails with: `thrown` itself, or, when it was a question, an error that says where to ask it. */
export function refuseQuestion(thrown: unknown, message: () => string): unknown {
  return isInterruptSignal(thrown) ? refusal(message()) : thrown;
}

/** What a stage fails with that called `$break` and asked a question as well. */
export function questionAfterBreak(stageId: string): Error {
  return refusal(
    `[footprint] stage '${stageId}' called $break and also asked a question. A pause would forget the $break. ` +
      'To end there, return nothing: `return scope.$break(reason)`. In a mounted chart, or a branch of a fork or ' +
      'selector, that ends only this part: the steps after it still run, unless the mount sets propagateBreak.',
  );
}

function refusal(message: string): Error {
  const error = new Error(message);
  refused.add(error);
  return error;
}

/** Was `error` a question that could not be asked? A signal that reaches here as it was thrown is one too. */
export function isRefusedQuestion(error: unknown): boolean {
  return refused.has(error as object) || isInterruptSignal(error);
}
