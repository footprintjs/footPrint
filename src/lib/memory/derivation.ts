/**
 * The minimum optional writer port. The engine's existing peer range still
 * supports ordinary stages. A helper call needs the full port before any read.
 * These are the writer's inputs, never a decoder or another saved format.
 */
import type { CommitBundle } from 'foottrace';
import type { ReadSourceOccurrence, RecordFrame } from 'foottrace/write';

// Only native calls set this out-of-band marker. It carries neither a
// reference to a frame nor a claim that an attempted write survived.
type ComputationUse = 'local' | 'mounted';
let used: WeakMap<object, ComputationUse> | undefined;
export function noteComputation(frame: RecordFrame): void {
  if (frame.log) (used ??= new WeakMap()).set(frame.log, 'local');
}
export function computationIn(log: object): ComputationUse | undefined {
  return used?.get(log);
}

/** A mapper can copy a child result into a parent commit under any name.
 * Carry the sharing restriction across each mount, even if a later policy
 * withdraws the child. This grants the parent no local derivation sources. */
export function protectMountedComputations(child: object, parent: object): void {
  if (used?.has(child) && !used.has(parent)) used.set(parent, 'mounted');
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

export function missingComputationMirror(): never {
  throw new TypeError('Sharing a computation requires a redaction policy and active mirror.');
}

/** Capture can change between commits. Even a null collection belongs only to the private log. */
export function hasEvaluations(history: readonly unknown[]): boolean {
  return history.some((bundle) => bundle != null && Object.hasOwn(bundle, 'unchangedSets'));
}

function hasDerivation(row: object): boolean {
  return Object.hasOwn(row, 'derivation');
}

/** Strip optional fields on the private copy, including fields unknown to older peer declarations. */
function withoutField<T extends object>(value: T, key: string): T {
  const copy = { ...value };
  Reflect.deleteProperty(copy, key);
  return copy;
}

/** A redacted source book cannot be rejoined through either kind of set, even in an empty patch. */
export function withoutComputation(bundle: CommitBundle): CommitBundle {
  const derived = bundle.trace.some(hasDerivation);
  if (!derived && !Object.hasOwn(bundle, 'unchangedSets')) return bundle;
  const served = withoutField(bundle, 'unchangedSets');
  if (derived) {
    served.trace = bundle.trace.map((row) =>
      hasDerivation(row) ? Object.freeze(withoutField(row, 'derivation')) : row,
    );
    Object.freeze(served.trace);
  }
  return Object.freeze(served);
}
