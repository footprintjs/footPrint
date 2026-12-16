import { deepEqual } from 'foottrace';

import { type RuntimeSnapshot, flowChart, FlowChartExecutor } from '../index.js';
import { assertObserved } from './assertion.js';
import { finishController, guardPort } from './call.js';
import { type DeliveryArm, runArm } from './delivery/arm.js';
import { ScenarioUnavailableError } from './policy.js';
import type { ScenarioArm } from './types.js';

export interface DeliveryScenario<T> {
  /** Supply independent executors without an existing deferred dispatcher. */
  fresh: () => ScenarioArm | Promise<ScenarioArm>;
  /** Limit for the four recorded hooks together in each arm. Default 10,000. */
  maxEvents?: number;
  observe: (snapshot: RuntimeSnapshot) => T;
  assertEqual: (actual: Awaited<T>, expected: Awaited<T>) => unknown;
}

/** Compare native callback order and the caller's business observation after each drain. */
export async function compareDelivery<T>({ fresh, observe, assertEqual, maxEvents = 10_000 }: DeliveryScenario<T>) {
  if (!Number.isSafeInteger(maxEvents) || maxEvents < 1) throw new ScenarioUnavailableError('invalid-delivery-limit');
  const seen = new WeakSet<FlowChartExecutor>();
  let inline: DeliveryArm;
  let deferred: DeliveryArm;
  const chart = flowChart(
    'Run inline',
    async () => {
      inline = await runArm('inline', await guardPort(fresh), seen, maxEvents);
    },
    'inline',
  )
    .addFunction(
      'Run deferred',
      async () => {
        deferred = await runArm('deferred', await guardPort(fresh), seen, maxEvents);
      },
      'deferred',
    )
    .addFunction(
      'Compare delivered events and observation',
      async () => {
        if (!deepEqual(inline.events, deferred.events)) throw new Error('Inline and deferred control events differ');
        const expected = await guardPort(observe, inline.snapshot);
        await assertObserved(assertEqual, await guardPort(observe, deferred.snapshot), expected);
      },
      'compare',
    )
    .build();
  const controller = new FlowChartExecutor(chart);
  await finishController(controller);
  return { inline: inline!, deferred: deferred!, controller };
}
