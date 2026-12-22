import type { RedactionVerdict } from './redactionValues.js';

/**
 * A plain record — the only shape a mapper is handed as a recording view (a class instance keeps its prototype).
 * Its prototype is `null` or ends the chain. Never compared with this realm's `Object.prototype`: under Jest, or in
 * any `vm` context, what `structuredClone` hands back (so all committed state) has the outer realm's.
 */
export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === null || Object.getPrototypeOf(proto) === null;
}

/** The stricter of two verdicts on the same value: whole over fields over clear; fields unite. */
export function stricter(a: RedactionVerdict | undefined, b: RedactionVerdict): RedactionVerdict {
  if (a === undefined || a.kind === 'clear' || b.kind === 'whole') return b;
  if (a.kind === 'whole' || b.kind === 'clear') return a;
  return { kind: 'fields', key: a.key, paths: [...new Set([...a.paths, ...b.paths])] };
}
