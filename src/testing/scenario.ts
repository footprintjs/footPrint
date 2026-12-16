import { FlowChartExecutor } from '../index.js';
import { finishController } from './call.js';
import { admitScenario, ScenarioUnavailableError } from './policy.js';
import { scenarioChart } from './scenario/chart.js';
import type { DriverContext } from './scenario/context.js';
import type { RunScenarioOptions, ScenarioArm, ScenarioRun } from './types.js';

/** Drive native legs under a declared finite pause budget; never retry failed work. */
export async function runOwnedScenario(
  input: RunScenarioOptions,
  seen: WeakSet<FlowChartExecutor>,
): Promise<ScenarioRun> {
  const { mode, maxPauses, ...options } = admitScenario(input);
  const freshExecutor = (arm: ScenarioArm) => {
    if (seen.has(arm.executor)) throw new ScenarioUnavailableError('factory-reused-executor');
    seen.add(arm.executor);
    return arm.executor;
  };
  const context: DriverContext = { options, mode, maxPauses, freshExecutor, pauses: 0, checkpoints: [], legs: [] };
  const driver = new FlowChartExecutor(scenarioChart(context));
  await finishController(driver);
  const executor = context.executor!;
  const snapshot = context.legs.at(-1) ?? executor.getSnapshot();
  return {
    controller: driver,
    executor,
    snapshot,
    state: snapshot.sharedState as Record<string, unknown>,
    pauses: context.pauses,
    checkpoints: context.checkpoints,
    legs: context.legs,
  };
}

/** Public independent scenario: ownership bookkeeping is private to the kit. */
export function runScenario(options: RunScenarioOptions): Promise<ScenarioRun> {
  return runOwnedScenario(options, new WeakSet());
}
