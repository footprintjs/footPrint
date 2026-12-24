/**
 * failedMapper — a mount whose mapper fails is a failed step.
 *
 * WHY one law for both mappers: a mapper is the mount's own work, so its failure is the mount's, as a stage's own
 * failure is the stage's. `onError` names the mount, the record has a stop for it, and the run rejects with what was
 * thrown, unless the mount keeps its errors (`catchError`). Through 15.x an `outputMapper` that threw was only logged:
 * the run went on without the sub-flow's result and finished as if nothing had failed.
 */
import { refuseQuestion } from '../../../pause/refusedQuestion.js';
import { isPauseSignal } from '../../../pause/types.js';
import { failStage } from '../failStage.js';
import type { MapperRole } from '../mapperEdits.js';
import { writeWhereParentDoes } from '../mountAddress.js';
import { recordBoundaryError } from '../stageError.js';
import type { Mount } from './mount.js';

/** End the mount as a failed step. Returns when the mount kept the error, else throws it. */
export function endFailedMapper(mount: Mount, mapper: MapperRole, thrown: unknown): void {
  if (isPauseSignal(thrown)) throw thrown; // control flow, not a failure
  const { deps, node, parent, traversal, subflowId, subflowName } = mount;
  const error = refuseQuestion(
    thrown,
    () =>
      `[footprint] Subflow mount "${subflowName}": interrupt() cannot be called inside its ${mapper}, where nobody can ` +
      'answer. Ask in a step before or after the mount, or in a step of the sub-flow.',
  );
  // First: a mapper sees more than the mount's own reads (what the sub-flow ended with), so this hides the text of its
  // error under any policy that selects something, and every later report of the same error stays hidden with it.
  recordBoundaryError(parent, error, `${mapper}Error`);
  if (parent.catchError) writeWhereParentDoes(parent);
  const kept = failStage(deps, { id: node.id, name: subflowName }, parent, undefined, traversal, error, {
    phase: 'exit',
    headline: `Error in ${mapper} for subflow (${subflowId}):`,
  });
  if (!kept) throw error;
}
