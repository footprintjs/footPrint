import { hasCircularReference } from '../capture/circular.js';
import { isDevMode } from '../devMode.js';

/**
 * Called only after write admission. Circular values can still be written,
 * but deep tracking falls back to the terminal proxy.
 */
export function warnCircularWrite(method: 'setValue' | 'updateValue', key: string, value: unknown): void {
  if (!isDevMode() || value === null || typeof value !== 'object' || !hasCircularReference(value)) return;
  // eslint-disable-next-line no-console
  console.warn(
    `[footprint] Circular reference detected in ${method}('${key}'). ` +
      'Writes past the cycle depth will use terminal proxy tracking. ' +
      'Consider flattening the data structure.',
  );
}
