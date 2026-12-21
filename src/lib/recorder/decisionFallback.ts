/**
 * The decider returned an id that names none of its branches, so the branch given to `setDefault()` ran.
 * No rule and no returned id chose that branch. The one shape and the one wording for the flow event, the
 * sentences and the control edge. It lives here, not in `engine/`, so a recorder can use it without a cycle.
 */
import { summarizeValue, SUMMARY_PREVIEW_LENGTH } from '../capture/summarize.js';

export interface DecisionFallback {
  fellBack: true;
  /**
   * The id the decider returned. Absent when a plain function returned it in a run with a redaction policy:
   * that value is run data, and no name in the policy can select it. A `decide()` id is written in the chart.
   */
  returned?: string;
}

/** The returned id as text, cut like every other value in the story. */
export function unknownBranchText(fallback: Partial<DecisionFallback>): string {
  return fallback.returned === undefined
    ? 'an id that names no branch'
    : `${summarizeValue(fallback.returned, SUMMARY_PREVIEW_LENGTH)}, which names no branch`;
}
