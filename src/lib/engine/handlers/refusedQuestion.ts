/**
 * refusedQuestion — `interrupt()` asked where nobody can be asked: in a sub-flow's mapper, or in the `items` selector
 * of a per-item step. There is no stage function for a resume to run again, so the answer would have nowhere to go.
 *
 * WHY it ends the run wherever it is asked: kept by a `catchError`, or left in its branch by a fan-out that goes on
 * without it, it would pass for an ordinary failure, and the run would finish as if nobody had asked anything.
 */
import { isInterruptSignal } from '../../pause/interrupt.js';

const refused = new WeakSet<object>();

/** What the step fails with: `thrown` itself, or, when it was a question, an error that says where to ask it. */
export function refuseQuestion(thrown: unknown, message: () => string): unknown {
  if (!isInterruptSignal(thrown)) return thrown;
  const refusal = new Error(message());
  refused.add(refusal);
  return refusal;
}

/** Was `error` a question that nobody could be asked? A signal that reaches here as it was thrown is one too. */
export function isRefusedQuestion(error: unknown): boolean {
  return refused.has(error as object) || isInterruptSignal(error);
}
