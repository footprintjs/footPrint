/** The flow event of a decider's dispatch. */
import type { DecisionEvidence } from '../../decide/types.js';
import type { DecisionFallback } from '../../recorder/decisionFallback.js';
import type { TraversalContext } from './types.js';

/** Event passed to FlowRecorder.onDecision. `fellBack` and `returned` are present only when the chart's default ran. */
export interface FlowDecisionEvent extends Partial<DecisionFallback> {
  decider: string;
  /** Display name of the branch that ran. */
  chosen: string;
  rationale?: string;
  description?: string;
  traversalContext?: TraversalContext;
  /** Structured decision evidence from decide() helper. */
  evidence?: DecisionEvidence;
}
