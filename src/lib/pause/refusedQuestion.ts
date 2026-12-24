/**
 * refusedQuestion — a question that cannot be asked. Three kinds:
 *
 * - `interrupt()` where nobody can be asked: in a sub-flow's mapper, or in the `items` selector of a per-item step.
 *   There is no stage function for a resume to run again, so the answer would have nowhere to go.
 * - A question from a stage that has already called `$break`. A pause would forget the break, because no checkpoint holds
 *   one, and the next stage would run after the answer. Ending quietly is no better: in a mounted chart or a branch
 *   `$break` ends only that part, so the stage after it would run without the answer.
 * - A question from a step that still runs when another one refuses its answer (`answerRefusal.ts`). The resume rejects,
 *   so nobody could answer it, but whoever hands questions on from `onPause` would already have asked somebody.
 *
 * WHY it ends the run wherever it is asked: kept by a `catchError`, or left in its branch by a fan-out that goes on
 * without it, it would pass for an ordinary failure, and the run would finish as if nobody had asked anything. For the
 * same reason it is never retried, and never becomes the cause of an `UnknownEffectError` (`attempt/runner.ts`).
 *
 * What it cannot do: the mark is on the error, so it is lost when another error takes this one's place on the way up.
 * That happens when the stage, another branch of its fork, or a per-item step around it also wrote a value that cannot
 * be stored, and in a `failFast` fan-out where another branch failed first.
 */
import { isInterruptSignal } from './interrupt.js';

/** On the global object, so the package's two builds in one process know each other's (as in `answerRefusal.ts`). */
const refused: WeakSet<object> = ((globalThis as Record<symbol, unknown>)[
  Symbol.for('footprintjs.refusedQuestions')
] ??= new WeakSet()) as WeakSet<object>;

/** What the step fails with: `thrown` itself, or, when it was a question, an error that says where to ask it. */
export function refuseQuestion(thrown: unknown, message: () => string): unknown {
  return isInterruptSignal(thrown) ? refusal(message()) : thrown;
}

/** What a stage fails with that called `$break` and then asked a question. */
export function questionAfterBreak(stageId: string): Error {
  return refusal(
    `[footprint] stage '${stageId}' called $break and then asked a question. A pause would forget the $break. ` +
      'To ask and then end, call $break after the last answer. To end without asking, leave the function: ' +
      '`return scope.$break(reason)`. In a mounted chart, or a branch of a fork or selector, that ends only this ' +
      'part, and the steps after it still run: hand the refusal on, so that the next step can read it.',
  );
}

/** What a stage fails with that asked a question after another step had refused its answer. */
export function questionAfterRefusal(stageId: string): Error {
  return refusal(
    `[footprint] stage '${stageId}' asked a question after another step had refused its answer. ` +
      'The resume ends with that refusal, so nobody is asked. Resume the same checkpoint again.',
  );
}

/**
 * An error that ends the run wherever it is thrown. `scope/refuseAnswer.ts` uses it too, for a call that names no step:
 * kept or retried, that mistake would let the run go past a question as well.
 */
export function refusal(message: string): Error {
  const error = new Error(message);
  refused.add(error);
  return error;
}

/**
 * Was `error` made by {@link refusal}? Asked where the library catches what a callback of the app throws and goes on: a
 * rule of `decide()`, an attempt of a retry loop. Unlike {@link isRefusedQuestion} it leaves an `interrupt()` alone.
 */
export function isRefusal(error: unknown): boolean {
  return refused.has(error as object);
}

/** Was `error` a question that could not be asked? A signal that reaches here as it was thrown is one too. */
export function isRefusedQuestion(error: unknown): boolean {
  return isRefusal(error) || isInterruptSignal(error);
}
