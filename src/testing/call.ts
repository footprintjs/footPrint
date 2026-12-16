import type { FlowChartExecutor } from '../index.js';
import { isInterruptSignal } from '../lib/pause/interrupt.js';
import { ScenarioUnavailableError } from './policy.js';

// A native interrupt belongs to the caller's chart. Across a helper's own
// stages carry it as an ordinary rejection, then give the caller its signal back.
const signals = new WeakMap<object, unknown>();

export async function guardPort<Args extends unknown[], Result>(
  port: (...args: Args) => Result,
  ...args: Args
): Promise<Awaited<Result>> {
  try {
    return await callPort(port, ...args);
  } catch (error) {
    if (!isInterruptSignal(error)) throw error;
    const rejected = new ScenarioUnavailableError('caller-interrupted');
    signals.set(rejected, error);
    throw rejected;
  }
}

export async function finishController(controller: FlowChartExecutor): Promise<void> {
  try {
    await controller.run();
  } catch (error) {
    if (typeof error === 'object' && error !== null && signals.has(error)) throw signals.get(error);
    throw error;
  }
  if (controller.isPaused()) throw new ScenarioUnavailableError('controller-paused');
}

/** Invoke a caller port without lending it a kit-owned receiver. Explicit binds remain native. */
export function callPort<Args extends unknown[], Result>(port: (...args: Args) => Result, ...args: Args): Result {
  return port(...args);
}
