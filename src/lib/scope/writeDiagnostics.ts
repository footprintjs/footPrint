import { hasCircularReference } from '../capture/circular.js';
import { isDevMode } from '../devMode.js';
import { RedactionRule } from '../memory/redaction.js';
import type { RedactionVerdict } from '../memory/redactionValues.js';
import type { RecorderContext, WriteEvent } from './types.js';

/**
 * Called only after write admission. Circular values can still be written,
 * but deep tracking falls back to the terminal proxy.
 */
export function warnCircularWrite(method: 'setValue' | 'updateValue', key: string, value: unknown): void {
  if (!isDevMode() || value === null || typeof value !== 'object' || !hasCircularReference(value)) return;
  const terminalProxy = method === 'setValue' ? 'Writes past the cycle depth will use terminal proxy tracking. ' : '';
  // eslint-disable-next-line no-console
  console.warn(
    `[footprint] Circular reference detected in ${method}('${key}'). ` +
      terminalProxy +
      'Consider flattening the data structure.',
  );
}

export function writeEvent(
  context: RecorderContext,
  key: string,
  value: unknown,
  operation: 'set' | 'update',
  verdict: RedactionVerdict,
): WriteEvent {
  return {
    ...context,
    key,
    value: RedactionRule.apply(verdict, value),
    operation,
    redacted: verdict.kind !== 'clear' || undefined,
  };
}
