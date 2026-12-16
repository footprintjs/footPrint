import { FlowChartExecutor } from '../index.js';
import { finishController } from './call.js';
import { readbackChart } from './readback/chart.js';
import type { ReadbackContext, ReadbackOptions } from './readback/types.js';

export type { QueryObservation, ReadbackOptions, SavedQuery } from './readback/types.js';

/** Literal equality of named public answers; an equal unknown remains unknown. */
export async function savedReadback(scenario: ReadbackOptions) {
  // An assertion may mutate its caller's array. Compare the entire declared set.
  const options = { ...scenario, queries: scenario.queries.map((query) => ({ ...query })) };
  const context: ReadbackContext = { options, rows: [] };
  const controller = new FlowChartExecutor(readbackChart(context));
  await finishController(controller);
  return {
    status: context.reason
      ? ('unavailable' as const)
      : context.rows.some((row) => row.status === 'unavailable')
      ? ('partial' as const)
      : ('checked' as const),
    reason: context.reason,
    rows: context.rows,
    gaps: context.root?.gaps,
    unread: context.stored?.unread,
    controller,
  };
}
