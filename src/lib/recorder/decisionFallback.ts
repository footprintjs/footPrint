/**
 * The decider returned an id that names none of its branches, so the branch given to `setDefault()` ran.
 * No rule and no returned id chose that branch. The one shape and the one wording for the flow event, the
 * sentences and the control edge. It lives here, not in `engine/`, so a recorder can use it without a cycle.
 */
import { SCOPE_PLACEHOLDER } from '../memory/redactionValues.js';

export interface DecisionFallback {
  fellBack: true;
  /**
   * The id the decider returned, cut to 80 characters. A plain function's value is `'[REDACTED]'` when the
   * stage read a value the redaction policy selects, as a break reason is (`docs/guides/scope.md`).
   */
  returned: string;
}

/** The returned id in a sentence. A value is quoted and a masked one is bare, so a hole never reads as a value. */
export function unknownBranchText({ returned }: Partial<DecisionFallback>): string {
  return `${returned === SCOPE_PLACEHOLDER ? returned : `"${returned}"`}, which names no branch`;
}
