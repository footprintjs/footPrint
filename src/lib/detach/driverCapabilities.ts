import type { DriverCapabilities } from './types.js';

/** Each in-process driver advertises the same hosts on its own capability object. */
export function inProcessCapabilities(): DriverCapabilities {
  return { browserSafe: true, nodeSafe: true, edgeSafe: true };
}
