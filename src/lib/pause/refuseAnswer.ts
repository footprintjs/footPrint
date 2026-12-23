/**
 * refuseAnswer — a step does not accept the answer it was given: it comes from the wrong person, or belongs to another
 * question.
 *
 * WHY a throw alone cannot say so: a step that fails in a branch leaves its failure there, and the run goes on. That is
 * right for a payment that failed. For an answer that was not accepted it would close the question, and the run would
 * go past it. So the error is marked, and the engine ends the run with it wherever it was thrown
 * (`engine/handlers/branchFailure.ts · endsTheRun`). The caller still has the checkpoint, and can answer it again.
 */

/**
 * The errors a step refused an answer with. On the global object, so the package's CommonJS and ESM builds (two module
 * instances in one process) share it: a mark the engine cannot see would let the run go past the question.
 */
const REFUSALS: WeakSet<object> = ((globalThis as Record<symbol, unknown>)[Symbol.for('footprintjs.refusedAnswers')] ??=
  new WeakSet<object>()) as WeakSet<object>;

/**
 * Refuse the answer this step was resumed with. Throws `error`, and `resume()` rejects with it.
 *
 * It does so wherever the step is: in a branch of a fork or selector, in a nested chart, with or without `failFast`,
 * and past a `catchError`. It is never retried. Nothing after the step runs and no other question is asked. The question
 * stays open: call `resume()` again with the same checkpoint and another answer.
 *
 * In a `run()` there is no answer to refuse: there it fails the step like any other error.
 *
 * @example
 * ```ts
 * resume: (scope, answer) => {
 *   const { by } = answer as { by: string };
 *   if (by !== scope.approver) refuseAnswer(new Error('Not the right person'));
 *   scope.approvedBy = by;
 * }
 * ```
 */
export function refuseAnswer(error: Error): never {
  // Only an object can carry the mark. A text given from plain JavaScript becomes an error with that message.
  const refusal: object = error !== null && typeof error === 'object' ? error : new Error(String(error));
  REFUSALS.add(refusal);
  throw refusal;
}

/** Did a step refuse its answer with `error`? */
export function isRefusedAnswer(error: unknown): boolean {
  return REFUSALS.has(error as object);
}

/** There was no answer to refuse: from here on `error` is an ordinary one. */
export function dropRefusal(error: unknown): void {
  REFUSALS.delete(error as object);
}
