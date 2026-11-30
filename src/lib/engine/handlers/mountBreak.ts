import type { BreakFlag } from './types.js';

// ─── Break propagation (opt-in via SubflowMountOptions.propagateBreak) ──
//
// If the subflow's inner traversal broke (because a stage called
// `scope.$break(reason)`) AND the mount declared `propagateBreak: true`,
// forward the break state to the PARENT's breakFlag. The parent
// traverser will see `shouldBreak` on its next step and stop.
//
// Without this, inner breaks are locally scoped to the subflow — the
// parent continues as if the subflow returned normally.
//
// IMPORTANT: this runs BEFORE `outputMapping` below, intentionally. The
// outputMapper still executes, so the subflow's partial result still
// lands in the parent scope. Consumers who need to suppress output on
// break check the break state inside their outputMapper and early-return.
// See `SubflowMountOptions.propagateBreak` JSDoc for rationale.
export function propagateMountedBreak(
  inner: BreakFlag,
  outer: BreakFlag,
  report: (reason: string | undefined) => void,
): void {
  if (!inner.shouldBreak) return;
  outer.shouldBreak = true;
  if (inner.reason !== undefined && outer.reason === undefined) outer.reason = inner.reason;
  // Raise a parent-level onBreak event so recorders can distinguish
  // the inner originating break (fired inside the subflow) from this
  // propagated one (fired at the mount level on the parent).
  report(inner.reason);
}
