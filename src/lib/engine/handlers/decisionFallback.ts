/** A returned branch id that names no branch: what the records may say about it, and the dev-mode warning. */
import { SUMMARY_PREVIEW_LENGTH } from '../../capture/summarize.js';
import { isDevMode } from '../../devMode.js';
import { thrownText } from '../../errors/errorInfo.js';
import { parseBranchSegment } from '../../ids/branchSegment.js';
import type { StageContext } from '../../memory/StageContext.js';
import { type DecisionFallback, unknownBranchText } from '../../recorder/decisionFallback.js';
import { firstTimeThisRun } from '../../scope/runNotices.js';
import type { StageNode } from '../graph/StageNode.js';

/**
 * The id is text the stage's code made, from a plain function or from a rule's `then`, so it is served under that
 * one law (`RedactionRule · retainStageText`): by its name `logs.returnedBranch`, and by what the stage read and
 * its args hold. Cut here, so no recorder keeps a long value.
 *
 * `returned` is any value: a JavaScript caller can leave out the default of `decide()` or a rule's `then`, and the
 * chart's default must still run. Turning it into text never throws.
 */
export function decisionFallback(context: StageContext, returned: unknown, input: unknown): DecisionFallback {
  const sources = { input, selectedReads: context.taintedReads };
  const rule = context.getRedactionRule();
  const served = rule ? rule.retainStageText(['logs', 'returnedBranch'], returned as string, sources) : returned;
  const text = typeof served === 'string' ? served : thrownText(served);
  const cut = text.length > SUMMARY_PREVIEW_LENGTH ? `${text.slice(0, SUMMARY_PREVIEW_LENGTH - 3)}...` : text;
  return { fellBack: true, returned: cut };
}

/**
 * Dev mode: a `decide()` table that names a missing branch is a mistake in the chart. A plain function that
 * relies on `setDefault()` for unmatched values is ordinary use, so it gets no warning. Said once per run for a
 * decider and an id, however often a loop, a mounted chart or the items of a fan-out reach it.
 */
export function warnUnknownBranch(
  context: StageContext,
  node: StageNode<any, any>,
  children: readonly StageNode<any, any>[],
  fallback: DecisionFallback,
  chosenName: string,
): void {
  if (!isDevMode()) return;
  // `each~3/route` is the same decider as `each~0/route`. The last part is the stage's own id, and may hold a `~`.
  const decider = node.id
    .split('/')
    .map((part, at, path) => (path[at + 1] && parseBranchSegment(part)?.parentStageId) || part);
  const rule = context.getRedactionRule();
  if (rule && !firstTimeThisRun(rule, JSON.stringify(['unknown-branch', decider, fallback.returned]))) return;
  const branches = children.map((child) => child.branchId ?? child.id).filter((id) => id !== 'default');
  // eslint-disable-next-line no-console
  console.warn(
    `[footprint] Decider '${node.name}' (${decider.join('/')}): decide() chose ${unknownBranchText(fallback)} ` +
      `(branches: ${branches.join(', ')}). The chart's default ran instead: ${chosenName}. ` +
      'Correct the id in the rule or the default, or add the branch.',
  );
}
