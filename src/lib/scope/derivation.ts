/** Private, synchronous handoff. Coordinates come from the actual read, never a
 * stage-wide bag of names, a second read, or a mutable 'next write' flag. */
import { normaliseStateKey } from 'foottrace/paths';

import {
  type Computation,
  type NumericOrder,
  type OperandRead,
  noteComputation,
  requireDerivedFrame,
} from '../memory/derivation.js';
import { mountRecordFor, readOperand, stageComputation } from '../memory/StageContext.js';
import { scopeRunFrame, scopeRuntimeFor } from './runtime.js';
import { derivationPort } from './ScopeFacade.js';

function shown(full: boolean, value: unknown) {
  return full && typeof value === 'number' && Number.isFinite(value) ? { value } : {};
}

function operand(
  key: string,
  raw: unknown,
  { occurrence }: OperandRead,
  segment: number | undefined,
  full: boolean,
  address: readonly string[],
) {
  const path = normaliseStateKey([...(occurrence?.stateAddress ?? address), key]);
  return {
    key: path,
    ...(occurrence && segment !== undefined && { segment, ordinal: occurrence.ordinal }),
    ...shown(full, raw),
  };
}

export function applyDerivation(
  scope: object,
  output: string,
  left: string,
  op: NumericOrder,
  right: string | number,
  evaluate: (actual: unknown, threshold: unknown) => boolean | null,
): void {
  const target = scopeRuntimeFor(scope)?.target;
  const frame = target && scopeRunFrame(target);
  const port =
    frame && !frame.retired && scopeRunFrame(scope) === frame && derivationPort(target, readOperand, stageComputation);
  if (!port) throw new TypeError('derive() requires a live native stage scope.');
  const record = mountRecordFor(port.context);
  const writer = requireDerivedFrame(record);
  const policy = port.context.getPolicy();
  const segment = writer.sourceSegment();
  const a: OperandRead = {};
  const b: OperandRead = left === right ? a : {};
  const actual = port.read(left, a);
  const threshold = typeof right === 'number' ? right : right === left ? actual : port.read(right, b);
  // The threshold verdict must see BOTH reads. A mark acquired by a read
  // observer also counts, even when the earlier receipt was originally clear.
  const rule = port.rule;
  const served = rule.serveThreshold(left, threshold);
  const result = evaluate(actual, threshold);
  const hidden =
    a.masked ||
    b.masked ||
    served.thresholdRedacted ||
    rule.masksActual(left) ||
    (typeof right === 'string' && rule.masksActual(right)) ||
    rule.masksActual(output);
  noteComputation(record);
  if (hidden) {
    port.set(output, result, hidden);
    return;
  }
  // The writer still needs input keys to withhold an output if the stage
  // marks an operand later. Without write provenance no descriptor is saved.
  const full = policy.writeProvenance === 'reads-prefix' && policy.readTracking === 'full';
  const proof: Computation = {
    version: 1,
    op,
    left: operand(left, actual, a, segment, full, record.address),
    right:
      typeof right === 'number'
        ? { literal: true, ...shown(full, served.threshold) }
        : operand(right, served.threshold, b, segment, full, record.address),
    outcome: result === null ? 'unknown' : 'evaluated',
    ...(result === null && { reason: actual == null || threshold == null ? 'missing' : 'invalid' }),
  };
  port.set(output, result, false, proof);
}
