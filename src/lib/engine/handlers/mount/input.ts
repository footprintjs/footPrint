/**
 * input — a mount's way in: run the `inputMapper`, and tell the observers that the sub-flow is entered.
 *
 * The mapper runs on EVERY entry. Its result is the stages' read-only args (`$getArgs()`), and a re-entered sub-flow's
 * stages read the same args they read before the pause: the parent's view is the same one, for it was blocked in this
 * mount. What a resume changes is only the SEED (`child.ts`).
 */
import type { InputObservation } from '../../../capture/subflowCapability.js';
import { createNativeMappingBinding } from '../../../memory/RunFrame.js';
import { commitStageWrites } from '../commitStage.js';
import { keepError, keepsError, tellKeptError } from '../keptError.js';
import { detachMappedInput } from '../mappedInput.js';
import { mapperScope } from '../mapperScope.js';
import { writeWhereParentDoes } from '../mountAddress.js';
import { recordBoundaryError } from '../stageError.js';
import { getInitialScopeValues } from '../SubflowInputMapper.js';
import type { Mount } from './mount.js';

export interface MountInput {
  readonly values: Record<string, unknown>;
  /** The hand-off of the mapper's reads, when the run records it. */
  readonly observed: InputObservation | undefined;
}

/** The mapped input, or nothing when the mapper failed and the mount kept its error (`catchError`). */
export function mapInput(mount: Mount): MountInput | undefined {
  const { deps, options, parent, policy } = mount;
  const observed = mount.capture?.beginInput(deps.executionRuntime, parent, options);
  if (!options) return { values: {}, observed };
  // Open while the mapper runs and its result is detached; a read after that is refused.
  const parentView = mapperScope(parent, 'inputMapper');
  observed?.watch(parentView.scope as object);
  try {
    // The rule rides along: a key the mapper copies a selected value into
    // inherits its redaction before the seed is written (the taint rule).
    const values = detachMappedInput(
      getInitialScopeValues(
        parentView.scope,
        options,
        policy.redaction,
        options.inputMapper ? createNativeMappingBinding(mount.frame) : undefined,
      ),
    );
    return { values, observed };
  } catch (error: unknown) {
    endFailedInput(mount, error);
    return undefined;
  } finally {
    parentView.close();
  }
}

/** The mapper failed. The mount keeps its error, or it goes on up. */
function endFailedInput(mount: Mount, error: unknown): void {
  const { deps, parent } = mount;
  mount.explanation?.mark('inputHandoff', 'capture-failed', 'failed');
  const retained = recordBoundaryError(parent, error, 'inputMapperError');
  deps.logger.error(`Error in inputMapper for subflow (${mount.subflowId}):`, { error: retained });
  if (!keepsError(parent, error, deps.signal)) throw error;
  writeWhereParentDoes(parent);
  keepError(parent, error);
  commitStageWrites(parent, 'exit');
  tellKeptError(deps, mount.subflowName, parent, mount.traversal, error);
}

/** Tell the observers: this mount ran, with this input. The sub-flow's own stages come after, as stages of their own. */
export function tellEntry(mount: Mount, values: Record<string, unknown>): void {
  const { deps, node, subflowName, traversal } = mount;
  const rule = mount.policy.redaction;
  // The RETAINED form of the mapped input: an inputMapper may inject values from anywhere, so the seed is scrubbed
  // under the policy before any recorder sees it. The same object when nothing in it is redacted.
  const served = rule ? rule.retainBoundary(values) : values;
  // `FlowSubflowEvent.description` is what this sub-flow DOES, so it comes from the sub-flow's own root stage. The
  // mount node never carries a description, so a marker set on the root (agentfootprint's `'Agent: ReAct loop'`)
  // reaches the observers only from there.
  const description = mount.definition?.root?.description ?? node.description;
  deps.narrativeGenerator.onSubflowEntry(subflowName, mount.subflowId, description, traversal, served);
  // After onSubflowEntry (proposal #003), so "did this stage run" is asked of a mount as of any other kind of step.
  deps.narrativeGenerator.onStageExecuted(node.name, description, traversal, 'subflow-mount');
}
