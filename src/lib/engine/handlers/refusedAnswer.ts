/**
 * refusedAnswer — the engine's side of `refuseAnswer(scope, error)`: the step that a scope speaks for, and what the run
 * fails with. What a refusal stops, and why, is in `pause/answerRefusal.ts`.
 */
import { terminalCategory } from '../../attempt/category.js';
import type { StageContext } from '../../memory/StageContext.js';
import { letRefuse } from '../../pause/answerRefusal.js';
import type { HandlerDeps } from '../types.js';

type Resumed = Pick<HandlerDeps, 'resume'>;

/** Whoever holds one of `scopes` may refuse the answer in the name of the step that `context` runs. */
export function hearRefusals({ resume }: Resumed, context: StageContext, ...scopes: unknown[]): void {
  if (!resume) return;
  const { refusal } = resume;
  const at = context.failureIdentity;
  for (const scope of scopes) letRefuse(scope as object, (error) => refusal.refuse(context, { error, at }));
  context.answerRefused = () => refusal.of(context) !== undefined;
}

/** What the run fails with that ended with `thrown`: the refusal, when a step refused its answer. */
export function runFailure({ resume }: Resumed, root: StageContext, thrown: unknown): unknown {
  const refused = resume?.refusal.first;
  if (!refused || Object.is(refused.error, thrown)) return thrown;
  // The failure that came out is another one's. Name the step that refused.
  if (refused.at) root.failureState.capture(refused.error, terminalCategory(refused.error), refused.at);
  return refused.error;
}
