/**
 * refusedAnswer — the engine's side of `refuseAnswer(scope, error)`: the step that a scope speaks for, and what the run
 * fails with. What a refusal stops, and why, is in `pause/answerRefusal.ts`.
 */
import { terminalCategory } from '../../attempt/category.js';
import { stageRunFrameFor } from '../../memory/RunFrame.js';
import type { StageContext } from '../../memory/StageContext.js';
import { letRefuse } from '../../pause/answerRefusal.js';
import { requireScopeRuntime } from '../../scope/runtime.js';
import type { HandlerDeps } from '../types.js';

type Resumed = Pick<HandlerDeps, 'resume'>;

/**
 * Whoever holds `rawScope` or `scope`, the port behind them, or any other view of the step may refuse the answer in the
 * name of the step that `context` runs. Every view of a step shares its frame.
 */
export function hearRefusals({ resume }: Resumed, context: StageContext, rawScope: unknown, scope: unknown): void {
  if (!resume) return;
  const { refusal } = resume;
  const at = context.failureIdentity;
  const refuse = (error: Error) => refusal.refuse(context, { error, at });
  const { target } = requireScopeRuntime(rawScope);
  for (const key of [rawScope, scope, target, stageRunFrameFor(context)]) if (key) letRefuse(key, refuse);
  context.answerRefused = () => refusal.of(context) !== undefined;
}

/** What the run fails with that ended with `thrown`: the refusal, when a step refused its answer. */
export function runFailure({ resume }: Resumed, root: StageContext, thrown: unknown): unknown {
  const refused = resume?.refusal.first;
  if (!refused) return thrown;
  const { error, at } = refused;
  // What came out is another failure, or the refusal as it stopped another step. Name the step that refused.
  const known = root.failureState.known(error)?.stage?.runtimeStageId;
  if (at && known !== at.runtimeStageId) root.failureState.capture(error, terminalCategory(error), at);
  return error;
}
