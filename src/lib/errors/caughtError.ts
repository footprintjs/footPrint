/**
 * caughtError.ts — `catchError`: the declaration, what it leaves in state, and where it may be declared.
 *
 * A step with `catchError` that fails does not end the run. Its error is kept in state and the next step runs, so the
 * chart answers a failure the way it answers anything else: a decider reads the key and picks a branch. That is why
 * there is no second kind of edge for errors. The engine's half is `engine/handlers/keptError.ts`.
 */
import { isDeniedSegment } from 'foottrace/paths';

import type { AttemptCategory } from '../attempt/types.js';

/** Keep the step's error in state and go on, instead of failing the run. */
export interface CatchErrorConfig {
  /**
   * The state key the error is kept under, as a {@link CaughtError}. The key is the engine's: it holds the error of
   * the step's last pass, and a pass that does not fail takes it away.
   */
  readonly into: string;
}

/** What a failed step with `catchError` leaves in state. Plain strings, so it can be stored, sent and compared. */
export interface CaughtError {
  readonly message: string;
  /** The error's class name, when it has one (`'TypeError'`). */
  readonly name?: string;
  /** The error's own code, when it carries one (`'ECONNRESET'`). */
  readonly code?: string;
  /** What kind of failure it was, as the attempt records say it. */
  readonly category: AttemptCategory;
  /** The step that failed. For a sub-flow it is the step inside, with its path (`'payment/charge'`). */
  readonly stageId: string;
}

/** Where a `catchError` is declared. `'parallel function'` is a function that runs as one branch of a fan-out. */
export type CatchErrorSite = 'step' | 'decider' | 'selector' | 'parallel function';

/** Where `node` stands. `sideBySide`: it is a branch of a fan-out. */
export function catchErrorSite(
  node: { deciderFn?: unknown; selectorFn?: unknown; nextNodeSelector?: unknown; isSubflowRoot?: boolean },
  sideBySide = false,
): CatchErrorSite {
  if (node.deciderFn) return 'decider';
  if (node.selectorFn || node.nextNodeSelector) return 'selector';
  return sideBySide && !node.isSubflowRoot ? 'parallel function' : 'step';
}

/** Why this `catchError` is refused there, or `undefined`. The builder and the run-time door for returned nodes ask it. */
export function catchErrorProblem(rule: unknown, site: CatchErrorSite): string | undefined {
  if (site === 'decider' || site === 'selector') {
    return (
      `a ${site} cannot have catchError: without its answer there is no branch to take. Do the work that can fail in ` +
      'the step before it, and declare catchError there.'
    );
  }
  if (site === 'parallel function') {
    return (
      'a function that runs as a parallel branch cannot have catchError: what it writes stays in the branch, so the ' +
      'steps after the fan-out would not see the error. Put the work in a chart of its own and mount that as the ' +
      'branch, with catchError in the mount options.'
    );
  }
  const into = rule !== null && typeof rule === 'object' ? (rule as Partial<CatchErrorConfig>).into : undefined;
  if (typeof into !== 'string' || into === '') {
    return "catchError needs into, the state key to keep the error under: catchError({ into: 'chargeError' }).";
  }
  return isDeniedSegment(into)
    ? `catchError cannot keep the error under '${into}': no state key may have that name.`
    : undefined;
}
