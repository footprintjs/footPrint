import type { PausableHandler } from '../pause/types.js';
import type { FlowChartBuilder } from './FlowChartBuilder.js';
import type { FlowChartOptions, StageFunction } from './types.js';

/** @internal Shared linear seed initialization, after the caller has allocated its native builder. */
export function startFlowChart<TOut, TScope>(
  builder: FlowChartBuilder<TOut, TScope>,
  name: string,
  fn: StageFunction<TOut, TScope> | PausableHandler<TScope>,
  id: string,
  options?: FlowChartOptions,
): FlowChartBuilder<TOut, TScope> {
  // Attach StructureRecorders BEFORE start() so the seed event fires through
  // the normal dispatcher path (no replay needed). Iteration order matches
  // array order, matching the fluent `.attachStructureRecorder()` chain
  // semantics.
  if (options?.structureRecorders) {
    for (const rec of options.structureRecorders) {
      builder.attachStructureRecorder(rec);
    }
  }
  return builder.start(name, fn, id, options?.description, {
    ...(options?.retry && { retry: options.retry }),
    ...(options?.touches && { touches: options.touches }),
    ...(options?.catchError !== undefined && { catchError: options.catchError }),
    ...(options?.tags && { tags: options.tags }),
    outsideInputs: options?.outsideInputs,
  });
}
