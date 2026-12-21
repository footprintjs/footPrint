/** A returned branch id that names no branch: what the event may say about it, and the dev-mode warning. */
import { SUMMARY_PREVIEW_LENGTH } from '../../capture/summarize.js';
import { isDevMode } from '../../devMode.js';
import type { StageContext } from '../../memory/StageContext.js';
import type { DecisionFallback } from '../../recorder/decisionFallback.js';
import type { StageNode } from '../graph/StageNode.js';

/**
 * A `decide()` id is chart text and is already in the evidence. What a plain function returned is text the
 * stage's code made, so it is served under that one law (`RedactionRule · retainStageText`): by its name
 * `logs.returnedBranch`, and by what the stage read and its args hold. Cut here, so no recorder keeps a long value.
 */
export function decisionFallback(
  context: StageContext,
  returned: string,
  fromRules: boolean,
  input: unknown,
): DecisionFallback {
  const rule = fromRules ? undefined : context.getRedactionRule();
  const served = rule
    ? rule.retainStageText(['logs', 'returnedBranch'], returned, { input, selectedReads: context.taintedReads })
    : returned;
  const cut = served.length > SUMMARY_PREVIEW_LENGTH ? `${served.slice(0, SUMMARY_PREVIEW_LENGTH - 3)}...` : served;
  return { fellBack: true, returned: cut };
}

/**
 * Dev mode: a `decide()` table that names a missing branch is a mistake in the chart. A plain function that
 * relies on `setDefault()` for unmatched values is ordinary use, so it gets no warning. Once per decider and id.
 */
export function warnUnknownBranch(
  warned: Set<string>,
  node: StageNode<any, any>,
  children: readonly StageNode<any, any>[],
  returned: string,
  chosenName: string,
): void {
  const seen = JSON.stringify([node.id, returned]);
  if (!isDevMode() || warned.has(seen)) return;
  warned.add(seen);
  const branches = children.map((child) => child.branchId ?? child.id).filter((id) => id !== 'default');
  // eslint-disable-next-line no-console
  console.warn(
    `[footprint] Decider '${node.name}': decide() chose '${returned}', which names no branch ` +
      `(branches: ${branches.join(', ')}). The chart's default ran instead: ${chosenName}. ` +
      'Correct the id in the rule or the default, or add the branch.',
  );
}
