import { HandleImpl } from './handle.js';
import { register, unregister } from './registry.js';

/** Create a built-in driver's exact handle and publish it before any child work. */
export function registerDriverHandle(id: string, running = false): HandleImpl {
  const handle = new HandleImpl(id);
  register(handle);
  if (running) handle._markRunning();
  return handle;
}

/** Immediate or worker completion retires a handle after the terminal transition. */
export function finishDriverHandle(handle: HandleImpl, result: unknown): void {
  handle._markDone(result);
  unregister(handle.id);
}

export function failDriverHandle(handle: HandleImpl, error: Error): void {
  handle._markFailed(error);
  unregister(handle.id);
}
