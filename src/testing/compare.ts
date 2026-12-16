import { FlowChartExecutor } from '../index.js';
import { finishController, guardPort } from './call.js';
import { comparisonChart } from './comparison/chart.js';
import type { ComparisonContext } from './comparison/context.js';
import { admitScenario } from './policy.js';
import type { PauseResumeScenario } from './types.js';

/** Check selected public observations and preserve original read/assertion errors. */
export async function comparePauseResume<T>(scenario: PauseResumeScenario<T>) {
  const { mode, maxPauses, ...declared } = { ...scenario };
  admitScenario({ ...declared, mode, maxPauses, fresh: () => guardPort(declared.fresh, 'direct') });
  const context: ComparisonContext<T> = { scenario: declared, mode, maxPauses, seen: new WeakSet(), runs: {} };
  const controller = new FlowChartExecutor(comparisonChart(context));
  const onController = declared.onController;
  await onController?.(controller);
  await finishController(controller);
  return {
    reference: context.reference as Awaited<T>,
    direct: context.runs.direct!,
    run: context.runs.pause!,
    controller,
  };
}
