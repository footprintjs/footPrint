/** Shared finite work bounds for inert copying and capture recorder expansion. */
export const MAX_HISTORY_DATA_NODES = 100_000;
export const MAX_HISTORY_DATA_DEPTH = 256;

/** @internal Fixed diagnostic only; never carries source values, paths or adapter errors. */
export class HistoryDataError extends Error {
  constructor(readonly code: 'too-large' | 'invalid-data' | 'source-validation-limit') {
    super(code === 'too-large' ? 'Capture history data too large' : 'Capture history data refused');
  }
}

/** Fixed boundary reasons; no untrusted error text leaves the engine. */
export function historyFailureReason(error: unknown, boundary: 'evidence' | 'history'): string {
  if (error instanceof HistoryDataError) {
    if (error.code === 'source-validation-limit') return 'source-validation-limit';
    if (error.code === 'too-large') return `${boundary}-too-large`;
  }
  return `${boundary}-refused`;
}

/** @internal Preparation may retain object undefined before privacy; history keeps ordinary JSON omission. */
export interface HistoryDataCopyOptions {
  readonly onOmitted?: (path: readonly string[]) => void;
  readonly onCopiedObject?: (value: Record<string, unknown>, path: readonly string[]) => void;
  readonly preserveObjectUndefined?: boolean;
  /** Start the selected stored note's own data at the writer's depth origin. */
  readonly captureHistoryDataAtRoot?: boolean;
}

/** @internal Copy bounded inert data without invoking accessors, toJSON or application coercion. */
export function copyHistoryData(value: unknown, maxBytes: number, options?: HistoryDataCopyOptions): unknown {
  let bytes = 0;
  let nodes = 0;
  const preserveObjectUndefined = options?.preserveObjectUndefined === true;
  const ancestors = new Set<object>();
  const encoder = new TextEncoder();
  const charge = (text: string): void => {
    if (text.length > maxBytes - bytes) throw new HistoryDataError('too-large');
    bytes += encoder.encode(text).length;
    if (bytes > maxBytes) throw new HistoryDataError('too-large');
  };
  const copy = (item: unknown, depth: number, path: string[], objectSlot = false): unknown => {
    if (++nodes > MAX_HISTORY_DATA_NODES || depth > MAX_HISTORY_DATA_DEPTH) throw new HistoryDataError('invalid-data');
    if (item === undefined && objectSlot && preserveObjectUndefined) {
      // A preparation-only own slot still consumes a node and a conservative temporary value budget.
      charge('null');
      return undefined;
    }
    if (item === null || typeof item === 'string' || typeof item === 'boolean' || typeof item === 'number') {
      if (typeof item === 'number' && (!Number.isFinite(item) || Object.is(item, -0)))
        throw new HistoryDataError('invalid-data');
      charge(JSON.stringify(item));
      return item;
    }
    if (!item || typeof item !== 'object' || ancestors.has(item)) throw new HistoryDataError('invalid-data');
    const array = Array.isArray(item);
    if (Object.getPrototypeOf(item) !== (array ? Array.prototype : Object.prototype))
      throw new HistoryDataError('invalid-data');
    ancestors.add(item);
    charge(array ? '[]' : '{}');
    const output: Record<string, unknown> | unknown[] = array ? [] : {};
    const keys = Object.keys(item);
    if (keys.length > MAX_HISTORY_DATA_NODES - nodes) throw new HistoryDataError('invalid-data');
    // Arrays must be dense JSON arrays without extra properties. No silent dropping of holes or expandos.
    if (array && Object.getOwnPropertyDescriptor(item, 'length')?.value !== keys.length)
      throw new HistoryDataError('invalid-data');
    let written = 0;
    for (const key of keys) {
      const property = Object.getOwnPropertyDescriptor(item, key);
      if (!property || !Object.hasOwn(property, 'value')) throw new HistoryDataError('invalid-data');
      if (array && key !== String(written)) throw new HistoryDataError('invalid-data');
      // Ordinary JSON object omission. Arrays/root undefined remain refused; no snapshot-field allow-list.
      if (property.value === undefined && !array && !preserveObjectUndefined) {
        options?.onOmitted?.([...path, key]);
        continue;
      }
      if (written++) charge(',');
      if (!array) charge(JSON.stringify(key) + ':');
      const childDepth = key === 'data' && path.length === 0 && options?.captureHistoryDataAtRoot ? 0 : depth + 1;
      Object.defineProperty(output, key, {
        value: copy(property.value, childDepth, [...path, key], !array),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    ancestors.delete(item);
    if (!Array.isArray(output)) options?.onCopiedObject?.(output, path);
    return Object.freeze(output);
  };
  return copy(value, 0, []);
}

/** @internal Integrity of this JSON representation, not a value fingerprint or an authenticity signature. */
export async function historyDigest(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
}

/** One field order for both sides of the evidence digest; optional source/absence fields cannot drift. */
export function historyEvidence(value: Record<string, unknown>): Record<string, unknown> {
  const fields = ['capture', 'executionTree', 'recorders', 'readSources', 'absent', 'captureExtent', 'closure'];
  if (Object.keys(value).some((key) => key !== 'target' && !fields.includes(key)))
    throw new HistoryDataError('invalid-data');
  return Object.fromEntries(fields.filter((key) => Object.hasOwn(value, key)).map((key) => [key, value[key]]));
}
