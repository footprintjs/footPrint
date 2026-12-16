import type { FlowChartExecutor, ObserverDrainResult, RuntimeSnapshot } from '../../index.js';
import { ScenarioUnavailableError } from '../policy.js';
import type { ScenarioArm } from '../types.js';
import { type DeliveryEvent, eventLog, OBSERVER_ID } from './events.js';

export interface DeliveryArm {
  readonly events: readonly DeliveryEvent[];
  readonly snapshot: RuntimeSnapshot;
  readonly drain: ObserverDrainResult;
}

export async function runArm(
  delivery: 'inline' | 'deferred',
  { executor, options }: ScenarioArm,
  seen: WeakSet<FlowChartExecutor>,
  limit: number,
): Promise<DeliveryArm> {
  if (seen.has(executor)) throw new ScenarioUnavailableError('factory-reused-executor');
  seen.add(executor);
  // The first queued attachment fixes capture for the entire executor.
  if (
    executor.getSnapshot().observerStats ||
    [...executor.getScopeRecorders(), ...executor.getFlowRecorders()].some((r) => r.id === OBSERVER_ID)
  )
    throw new ScenarioUnavailableError('delivery-recorder-conflict');
  const log = eventLog(limit);
  executor.attachFlowRecorder(log.recorder, { delivery, capture: 'clone' });
  try {
    await executor.run(options);
    const drain = await executor.drainObservers();
    if (executor.isPaused()) throw new ScenarioUnavailableError('delivery-arm-paused');
    const snapshot = executor.getSnapshot();
    const stats = snapshot.observerStats;
    if (
      drain.failed ||
      drain.pending ||
      stats?.depth ||
      stats?.drops ||
      stats?.inlineDeliveries ||
      stats?.inflight ||
      stats?.terminalStranded
    )
      throw new ScenarioUnavailableError('delivery-incomplete');
    if (delivery === 'deferred' ? !stats?.perListener[OBSERVER_ID]?.events : !!stats)
      throw new ScenarioUnavailableError('delivery-tier-unconfirmed');
    return { events: log.read(), snapshot, drain };
  } finally {
    executor.detachFlowRecorder(OBSERVER_ID);
  }
}
