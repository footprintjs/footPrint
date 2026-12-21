/** A returned branch id that names no branch: what the event may say about it, and the dev-mode warning. */
import { isDevMode } from '../../devMode.js';
import type { StageContext } from '../../memory/StageContext.js';
import type { DecisionFallback } from '../../recorder/decisionFallback.js';
import type { StageNode } from '../graph/StageNode.js';

/**
 * `decide()` returns an id written in the chart. A plain function can return any run data, and an unmatched
 * value has no name a redaction policy could select it by, so an active policy keeps it off the event.
 */
export function decisionFallback(context: StageContext, returned: string, fromRules: boolean): DecisionFallback {
  const withheld = !fromRules && context.getRedactionRule?.()?.isInert() === false;
  return withheld ? { fellBack: true } : { fellBack: true, returned };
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
