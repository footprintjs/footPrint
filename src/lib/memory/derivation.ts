/**
 * The minimum optional writer port. The engine's existing peer range still
 * supports ordinary stages. A helper call needs the full port before any read.
 * These are the writer's inputs, never a decoder or another saved format.
 */
import type { CommitBundle } from 'foottrace';
import type { ReadSourceOccurrence, RecordFrame } from 'foottrace/write';

// Only native calls set this out-of-band marker. It carries neither a
// reference to a frame nor a claim that an attempted write survived.
let used: WeakSet<object> | undefined;
export function noteComputation(frame: RecordFrame): void {
  if (frame.log) (used ??= new WeakSet()).add(frame.log);
}
export function hasComputations(log: object): boolean {
  return used?.has(log) ?? false;
}

export type NumericOrder = 'gt' | 'gte' | 'lt' | 'lte';
export interface OperandRead {
  occurrence?: ReadSourceOccurrence;
  masked?: true;
}
interface Operand {
  key: string;
  segment?: number;
  ordinal?: number;
  value?: number;
}
export interface Computation {
  version: 1;
  op: NumericOrder;
  left: Operand;
  right: Operand | { literal: true; value?: number };
  outcome: 'evaluated' | 'unknown';
  reason?: 'missing' | 'invalid';
}

interface DerivedFrame {
  sourceSegment(): number | undefined;
  hiddenDerivedOutputs(): readonly string[];
  writeDerived(path: string[], value: boolean | null, proof: Computation): boolean;
}

export function requireDerivedFrame(frame: RecordFrame): DerivedFrame {
  const port = frame as RecordFrame & Partial<DerivedFrame>;
  if (
    typeof port.writeDerived !== 'function' ||
    typeof port.sourceSegment !== 'function' ||
    typeof port.hiddenDerivedOutputs !== 'function'
  )
    throw new TypeError('derive() requires a foottrace writer with native computation support.');
  return port as RecordFrame & DerivedFrame;
}

/** A redacted source book cannot be rejoined via handles retained in an immutable commit. */
export function withoutComputation(bundle: CommitBundle): CommitBundle {
  if (!bundle.trace.some((row) => Object.hasOwn(row, 'derivation'))) return bundle;
  const trace = Object.freeze(
    bundle.trace.map((row) => {
      if (!Object.hasOwn(row, 'derivation')) return row;
      const rest = { ...row };
      Reflect.deleteProperty(rest, 'derivation');
      return Object.freeze(rest);
    }),
  );
  return Object.freeze({ ...bundle, trace }) as CommitBundle;
}
