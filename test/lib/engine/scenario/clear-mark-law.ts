import { type Json, takeFromBundlesInLogs } from './bundles-in-logs.js';

/**
 * Only for byte comparisons against writers that predate Foottrace 5.
 * Each clear must be proved by the LIVE own field before the comparison
 * copy loses its mark. A persisted record cannot supply this proof.
 */
function ownUndefined(root: unknown, path: string): boolean {
  let value = root;
  for (const key of path.split('\u001f')) {
    if (!value || typeof value !== 'object') return false;
    const slot = Object.getOwnPropertyDescriptor(value, key);
    if (!slot || !Object.hasOwn(slot, 'value')) return false;
    value = slot.value;
  }
  return value === undefined;
}

/** Consumes only the copied rows made by the witness or the record comparison. */
export function takeClearMarks(bundle: Json): void {
  for (const row of bundle.trace) {
    if (!Object.hasOwn(row, 'cleared')) continue;
    if (
      row.cleared !== true ||
      row.verb !== 'set' ||
      typeof row.path !== 'string' ||
      !ownUndefined(bundle.overwrite, row.path)
    ) {
      throw new Error('Unproved clear at ' + String(row.path));
    }
    delete row.cleared;
  }
}

export function takeLogClearMarks(copy: unknown): void {
  takeFromBundlesInLogs(
    copy,
    'clear mark',
    (bundle) => bundle.trace.some((row: Json) => Object.hasOwn(row, 'cleared')),
    takeClearMarks,
  );
}
