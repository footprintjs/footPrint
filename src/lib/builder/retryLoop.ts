/**
 * retryLoop — `addRetryLoop`: a retry spelled out as ordinary nodes, attempt → reconcile → decide → wait and back, over
 * the one shared rule table. This file is the wiring only.
 *
 *   retryLoop/plan.ts    what was asked for, checked at build
 *   retryLoop/state.ts   what the loop keeps in state between its steps
 *   retryLoop/host.ts    its side of a scope: that state, and the calls to the outside
 *   retryLoop/steps.ts   the stage function of each node
 */
import { cappedWaitMs } from '../attempt/policy.js';
import type { RetryLoopBudget } from '../attempt/retryLoopContext.js';
import { resolveBackoffMs } from '../attempt/runner.js';
import type { IdempotencyKeyContext, RetryPolicy } from '../attempt/types.js';
import { type RetryLoopOptions, planOf } from './retryLoop/plan.js';
import { checkedState } from './retryLoop/state.js';
import { attemptStep, decideStep, reconcileStep, stopStep, waitStep } from './retryLoop/steps.js';

export type { RetryLoopContext, RetryLoopOptions } from './retryLoop/plan.js';
export type { RetryLoopState } from './retryLoop/state.js';

/** Builder-only composition interface; no runtime engine kind or new scope method. */
interface Builder {
  addFunction(name: string, fn: (scope: any) => any, id: string): this;
  addPausableFunction(
    name: string,
    handler: { execute(scope: any): any; resume(scope: any, input: unknown): any },
    id: string,
  ): this;
  addDeciderFunction(
    name: string,
    fn: (scope: any) => any,
    id: string,
  ): {
    addFunctionBranch(branch: string, name: string, fn: (scope: any) => any, description?: string, options?: any): any;
    end(): Builder;
  };
  touches(system: string, options: { idempotencyKey: (context: IdempotencyKeyContext) => string }): this;
  tag(...names: string[]): this;
}

/** `stamp` puts a budget on the node just added, or on the named branch: what `timeBudget()` counts for it. */
export function appendRetryLoop<TScope>(
  builder: Builder,
  id: string,
  supplied: RetryLoopOptions<TScope>,
  stamp: (budget: RetryLoopBudget, branch?: string) => void,
): void {
  const plan = planOf(id, supplied);
  const { retry, touches, idempotencyKey, into } = plan;
  const tag = `retry-loop:${id}`;
  const callback: RetryLoopBudget = { role: 'callback', timeoutMs: retry.timeoutMs };
  const control: RetryLoopBudget = { role: 'control' };

  builder
    .addFunction(`Attempt ${id}`, attemptStep(plan), id)
    .touches(touches, {
      // One key for the whole operation: a later pass takes the key of the pass before.
      idempotencyKey: (context) => {
        const previous = checkedState(plan, context.getState(into));
        return previous && !previous.terminal ? previous.idempotencyKey : idempotencyKey(context);
      },
    })
    .tag(tag);
  stamp({ ...callback, passes: retry.attempts });

  builder.addFunction(`Reconcile ${id}`, reconcileStep(plan), `${id}-reconcile`).tag(tag);
  stamp(callback);

  const decider = builder.addDeciderFunction(`Decide ${id}`, decideStep(plan), `${id}-decide`);
  builder.tag(tag);
  stamp(control);

  decider
    .addFunctionBranch(`${id}-retry`, `Wait ${id}`, waitStep(plan), undefined, { loopTo: id, tags: [tag] })
    .addFunctionBranch(`${id}-done`, `Done ${id}`, () => undefined, undefined, { tags: [tag] })
    .addFunctionBranch(`${id}-stop`, `Stop ${id}`, stopStep(plan), undefined, { tags: [tag] })
    .end();
  // Branch nodes are assigned their bounded helper costs by the builder after construction.
  stamp({ role: 'wait', waitMs: longestWaitMs(retry) }, `${id}-retry`);
  stamp(control, `${id}-done`);
  stamp(control, `${id}-stop`);
}

/** A backoff function is never called at build, so it counts as its cap. */
const longestWaitMs = ({ backoffMs, maxBackoffMs }: RetryPolicy): number | undefined =>
  typeof backoffMs === 'function' ? maxBackoffMs : cappedWaitMs(resolveBackoffMs(backoffMs, 1), maxBackoffMs);
