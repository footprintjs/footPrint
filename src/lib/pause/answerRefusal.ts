/**
 * answerRefusal — what a resumed run knows of an answer that one of its steps refused (`scope/refuseAnswer.ts`).
 *
 * WHY the run holds it, and not the error that the step throws: an error can be lost on its way up. The step catches it
 * itself, a rule of `decide()` or a retry loop does, or the step wrote a value that cannot be stored and fails with that
 * instead. Each of those would let the run go past the question. So a refusal ends the run as a cancellation does: no
 * step starts after it, no failure is kept or retried, and `resume()` rejects with the refusal, whatever came out.
 */
import type { TerminalFailureContext } from '../errors/terminalFailure.js';

export interface RefusedAnswer {
  readonly error: Error;
  /** The step that refused. */
  readonly at: TerminalFailureContext['stage'];
}

/** The refusals of ONE resumed run. `step` is the frame of a step: one object for all of its attempts. */
export class AnswerRefusal {
  readonly #byStep = new Map<object, RefusedAnswer>();

  refuse(step: object, refused: RefusedAnswer): void {
    if (!this.#byStep.has(step)) this.#byStep.set(step, refused);
  }

  /** The first refusal: what the run fails with. */
  get first(): RefusedAnswer | undefined {
    return this.#byStep.values().next().value;
  }

  /** What `step` refused its answer with, in any of its attempts. */
  of(step: object): Error | undefined {
    return this.#byStep.get(step)?.error;
  }

  /** Go on only while no answer was refused. */
  check(): void {
    const { first } = this;
    if (first) throw first.error;
  }
}

/**
 * How `refuseAnswer(scope, …)` reaches the run that `scope` belongs to. Only the scopes of a resumed run are here: any
 * other run has no answer to refuse. On the global object, so the package's CommonJS and ESM builds (two module
 * instances in one process) share it.
 */
const RUNS: WeakMap<object, (error: Error) => void> = ((globalThis as Record<symbol, unknown>)[
  Symbol.for('footprintjs.answerRefusals')
] ??= new WeakMap()) as WeakMap<object, (error: Error) => void>;

/** Let whoever holds `scope` refuse the answer of its run. */
export function letRefuse(scope: object, refuse: (error: Error) => void): void {
  RUNS.set(scope, refuse);
}

/** The way to the run of `scope`, when that is a resumed one. */
export function refusalFrom(scope: object): ((error: Error) => void) | undefined {
  return RUNS.get(scope);
}
