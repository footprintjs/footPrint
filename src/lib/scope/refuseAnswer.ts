/**
 * refuseAnswer — a step does not accept the answer it was given: it comes from the wrong person, or belongs to another
 * question.
 *
 * WHY a throw alone cannot say so: a step that fails in a branch leaves its failure there, and the run goes on. That is
 * right for a payment that failed. For an answer that was not accepted it would close the question, and the run would
 * go past it. So the refusal is told to the run itself (`pause/answerRefusal.ts`), and the run ends with it. The caller
 * still has the checkpoint, and can answer it again.
 *
 * Beside the scope registry, and not in `pause/`: it must know a step's scope from any other object.
 */
import { refusalFrom } from '../pause/answerRefusal.js';
import { isInterruptSignal } from '../pause/interrupt.js';
import { refusal } from '../pause/refusedQuestion.js';
import { isPauseSignal } from '../pause/types.js';
import { scopeRunFrame, scopeRuntimeFor } from './runtime.js';

/**
 * Refuse the answer this step was resumed with. Throws `error`, and `resume()` rejects with it.
 *
 * It does so wherever the step is: in a branch of a fork or selector, in a nested chart, in a rule of `decide()`, with
 * or without `failFast`, and past a `catchError`. It cannot be taken back: catching `error` changes nothing. The step
 * is never retried, no other step starts, and nobody is asked another question after it. Steps that run beside it
 * finish. The question stays open: call `resume()` again with the same checkpoint and another answer.
 *
 * In a `run()` there is no answer to refuse: there `error` is thrown like any other.
 *
 * @param scope - The scope that the step was given for this answer, or another view of it, such as `scope.$toRaw()`.
 *   Most other objects are seen as a mistake, also a scope kept from before the pause: the run then stops with an error
 *   that says so. Do not count on it. A `catch` around the call hides it, and the scope of another run that still goes
 *   on speaks for that run (docs/guides/execution-model.md lists what is not seen).
 * @param error - What `resume()` rejects with.
 *
 * @example
 * ```ts
 * resume: (scope, answer) => {
 *   const { by } = answer as { by: string };
 *   if (by !== scope.approver) refuseAnswer(scope, new Error('Not the right person'));
 *   scope.approvedBy = by;
 * }
 * ```
 */
export function refuseAnswer(scope: object, error: Error): never {
  const refused = asError(error);
  const frame = scopeRunFrame(scope);
  const ended = frame?.legEnded === true;
  const refuse = ended ? undefined : refusalFrom(scope, frame);
  if (refuse) refuse(refused);
  // A mistake in the call. Thrown as an ordinary error it could be kept, and the run would go past the question.
  else if (ended || !scopeRuntimeFor(scope)) {
    throw refusal(
      '[footprint] refuseAnswer(scope, error): the first argument is not the scope of a step that runs. Pass the ' +
        "scope that the step's function was given for this answer, not one from before the pause. A mapper of a " +
        'sub-flow has none: check the answer in a step.',
    );
  }
  throw refused;
}

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

/** From plain JavaScript anything can come. A question's own signal would be asked again, so it is no error here. */
function asError(error: unknown): Error {
  const isQuestion = isPauseSignal(error) || isInterruptSignal(error);
  return isObject(error) && !isQuestion ? (error as Error) : new Error(isQuestion ? 'Answer refused' : String(error));
}
