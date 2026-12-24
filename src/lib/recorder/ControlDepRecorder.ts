/**
 * ControlDepRecorder — control-dependence tracking from flow events (RFC-003 D5).
 *
 * The gap this fills:
 *   The backtracker's `controlDeps` option (D3) needs a `ControlDepLookup`:
 *   "which decider execution allowed this stage to run?" The engine knows
 *   this during traversal but the commit log doesn't record it — control
 *   flow is a FlowRecorder concern. This recorder is the standard producer:
 *   one subscription, one lookup, plug it straight into `causalChain`.
 *
 * How it works — two correlation structures built during traversal:
 *
 *   1. `parentOf` — the runtime ancestor chain, from every stage event's
 *      `traversalContext.parentRuntimeStageId` (RFC-003 D1). Crosses
 *      subflow boundaries; loop re-entries stay unambiguous because
 *      runtime ids differ per iteration.
 *
 *   2. `branchEntryToDecision` — on `onDecision`/`onSelected` the decision
 *      is recorded as PENDING; the next stage(s) executed whose
 *      `parentRuntimeStageId` IS the decider's runtimeStageId are its
 *      branch entries (1 for a decider, N = selected.length for a
 *      selector). Correlation is by parent-id + count, NOT by stage name —
 *      subflow-mount events carry path-prefixed inner-root names that
 *      don't match `FlowDecisionEvent.chosen`, and selectors emit a
 *      synthetic fork event sharing the selector's own runtimeStageId
 *      (excluded via the self-id guard). A branch that THROWS before
 *      completing consumes its slot via `onError`, so the post-fan-out
 *      convergence stage is never misattributed as a branch entry.
 *
 *   3. attempt stops (10.1) — `onAttempt`: a stage whose retry series STOPPED
 *      (it gave up, or a later attempt paused or was aborted; the shared
 *      predicate `recorder/attemptSeries.ts · isRetryEvidence`) made a decision of its
 *      own — the retry-or-stop decision, in the shape `decide()` produces. It
 *      is recorded beside the deciders as `kind: 'attempt-stop'`
 *      (`getDecisions()`, `getAttemptStop(id)`), `chosen: 'stop'`, the stop
 *      reason as its `ruleLabel`. It is NOT a branch entry: a control edge in
 *      `causalChain` links a stage to ANOTHER execution that governed it, and
 *      the stop governs the stage itself — so `lookup` is unchanged, and a
 *      reader walking a failed stage reads the stop off its decision record.
 *
 *   4. loop back-edges — `onLoop` (Foottrace’s `LoopBackEdges`): the re-entered
 *      target's parent is the branch that looped. A step AFTER the loop
 *      runs whenever the loop is left, so it must not inherit a decision
 *      that chose to go round again; a walk that passed the loop's gate
 *      (the step that chose the looping branch) skips the back-edge and
 *      goes on from the loop's entry.
 *
 *   `lookup(runtimeStageId)` then walks the ancestor chain from the stage
 *   upward; the first ancestor (or the stage itself) registered as a
 *   branch entry yields its governing decider — the NEAREST decision.
 *   Nested decisions compose naturally: the backtracker expands the
 *   decider node and asks again.
 *
 * Convention 4: state resets when `traversalContext.runId` changes — each
 * run (and each resume, which mints a fresh runId) starts clean. Control
 * chains therefore do NOT survive a pause/resume boundary: post-resume
 * stages cannot resolve pre-pause decisions.
 *
 * @example
 * ```typescript
 * import { controlDepRecorder } from 'footprintjs/trace';
 * import { causalChain } from 'foottrace';
 *
 * const ctrl = controlDepRecorder();
 * executor.attachCombinedRecorder(ctrl); // auto-routes to FlowRecorder channel
 *
 * await executor.run({ input });
 *
 * const dag = causalChain(commitLog, 'approve#2', keysRead, {
 *   controlDeps: ctrl.asLookup(),
 * });
 * ```
 */

import type { ControlDependency, ControlDepLookup } from 'foottrace';
import { LoopBackEdges, stageIdOf } from 'foottrace';

import type { DecisionEvidence, SelectionEvidence } from '../decide/types.js';
import type {
  FlowAttemptEvent,
  FlowDecisionEvent,
  FlowErrorEvent,
  FlowLoopEvent,
  FlowRecorder,
  FlowSelectedEvent,
  FlowStageEvent,
} from '../engine/narrative/types.js';
import { isRetryEvidence } from './attemptSeries.js';
import { type DecisionFallback, unknownBranchText } from './decisionFallback.js';

/**
 * One recorded decision/selection event (RFC-003 D5). With `fellBack`, no rule chose the branch that ran:
 * `ruleLabel` and `defaultLabel` are absent, and `evidence.chosen` is the id that names no branch.
 */
export interface ControlDecisionRecord extends Partial<DecisionFallback> {
  /**
   * `'attempt-stop'` for a stage's own retry-or-stop decision that STOPPED its series (10.1) — then
   * `deciderRuntimeStageId` is the stage's execution, `chosen` is `'stop'`, `evidence` the attempt's decision and
   * `ruleLabel` the stop reason. Absent for a decider / selector.
   */
  kind?: 'attempt-stop';
  /** runtimeStageId of the decider/selector execution step. */
  deciderRuntimeStageId: string;
  /** Chosen branch display name (decider) or selected names (selector). */
  chosen: string | readonly string[];
  /** Structured evidence from decide()/select(), when the stage used them. */
  evidence?: DecisionEvidence | SelectionEvidence;
  /**
   * The decide() rule label that produced the decision (e.g. 'Good credit').
   * Deciders only — a selector picks N branches and no single label
   * attributes to all of them (inspect `evidence` instead).
   */
  ruleLabel?: string;
  /**
   * What falling back to the default branch MEANS (`decide()`'s `{ branch, label }` default), present only
   * when the decision WAS the default — no rule matched. Kept apart from `ruleLabel` because no rule made
   * this decision; `DecisionEvidence.defaultLabel` alone cannot say which way it went, since decide()
   * puts it on both exits.
   */
  defaultLabel?: string;
}

export interface ControlDepRecorderOptions {
  /** Opt in to a same-run collection acknowledgement in the snapshot bundle. */
  captureCoverage?: boolean;
  /** Recorder id. Defaults to `control-deps-N` (auto-incremented). */
  id?: string;
}

/** A decision awaiting branch-entry correlation. */
interface PendingDecision {
  deciderId: string;
  /** How many branch entries are still expected (decider: 1, selector: N). */
  remaining: number;
}

let _counter = 0;

/**
 * Keeps the reason for each turn: the rule, and the value that it saw.
 *
 * @param options - The name of this recorder, as `id`.
 */
export function controlDepRecorder(options: ControlDepRecorderOptions = {}): ControlDepRecorder {
  return new ControlDepRecorder(options);
}

/**
 * Stateful accumulator that watches FlowRecorder events and answers
 * "which decision allowed this stage to run?" Attach via
 * `executor.attachCombinedRecorder(recorder)` (or `attachFlowRecorder`).
 */
export class ControlDepRecorder implements FlowRecorder {
  readonly id: string;

  /** Runtime ancestor chain: runtimeStageId → parentRuntimeStageId (D1). */
  private readonly parentOf = new Map<string, string>();
  /** Recorded decisions, keyed by decider runtimeStageId. */
  private readonly decisions = new Map<string, ControlDecisionRecord>();
  /** Branch-entry runtimeStageId → governing decider runtimeStageId. */
  private readonly branchEntryToDecision = new Map<string, string>();
  /** Decisions whose branch entries have not all been seen yet. */
  private pending: PendingDecision[] = [];
  /** Stage ids that already consumed a pending slot (entry OR error). */
  private readonly consumedSlots = new Set<string>();
  /** Loop back-edges in the ancestor chain, and which steps they govern. */
  private readonly loops = new LoopBackEdges();
  /** Convention 4 — runId of the run currently being recorded. */
  private lastRunId?: string;
  private readonly captureCoverage: boolean;
  private captureRunId?: string;
  private captureIntact = false;

  constructor(options: ControlDepRecorderOptions = {}) {
    this.captureCoverage = options.captureCoverage === true;
    this.id = options.id ?? `control-deps-${++_counter}`;
  }

  onRunStart(event: import('../engine/narrative/types.js').FlowRunEvent): void {
    if (this.captureCoverage) {
      const runId = event.traversalContext?.runId;
      if (runId) this.resetIfNewRun(runId);
      this.captureRunId = runId;
      this.captureIntact = true;
    }
  }

  // ── FlowRecorder hooks ────────────────────────────────────────────────

  onDecision(event: FlowDecisionEvent): void {
    const ctx = event.traversalContext;
    if (!ctx) return;
    this.resetIfNewRun(ctx.runId);

    const deciderId = ctx.runtimeStageId;
    const ruleLabel = event.fellBack ? undefined : matchedRuleLabel(event.evidence);
    const defaultLabel = event.fellBack ? undefined : fellBackLabel(event.evidence);
    this.decisions.set(deciderId, {
      deciderRuntimeStageId: deciderId,
      chosen: event.chosen,
      ...(event.evidence && { evidence: event.evidence }),
      ...(ruleLabel !== undefined && { ruleLabel }),
      ...(defaultLabel !== undefined && { defaultLabel }),
      ...(event.fellBack && { fellBack: event.fellBack, returned: event.returned }),
    });
    this.pending.push({ deciderId, remaining: 1 });
  }

  onAttempt(event: FlowAttemptEvent): void {
    const ctx = event.traversalContext;
    const { record } = event;
    if (!ctx || record.next !== 'stop' || !isRetryEvidence(record)) return;
    this.resetIfNewRun(ctx.runId);
    this.decisions.set(record.series, {
      kind: 'attempt-stop',
      deciderRuntimeStageId: record.series,
      chosen: 'stop',
      evidence: record.decision,
      ruleLabel: record.reason,
    });
  }

  onSelected(event: FlowSelectedEvent): void {
    const ctx = event.traversalContext;
    if (!ctx) return;
    this.resetIfNewRun(ctx.runId);
    const deciderId = ctx.runtimeStageId;
    this.decisions.set(deciderId, {
      deciderRuntimeStageId: deciderId,
      chosen: [...event.selected],
      ...(event.evidence && { evidence: event.evidence }),
    });
    // An empty selection is evidence too, but it cannot govern a branch or the continuation.
    if (event.selected.length === 0) return;
    this.pending.push({ deciderId, remaining: event.selected.length });
  }

  /** A `loopTo` hop: the next step whose parent is this execution re-enters the loop. */
  onLoop(event: FlowLoopEvent): void {
    const ctx = event.traversalContext;
    if (!ctx) return;
    this.resetIfNewRun(ctx.runId);
    this.loops.noteLoop(ctx.runtimeStageId);
  }

  onStageExecuted(event: FlowStageEvent): void {
    const ctx = event.traversalContext;
    if (!ctx) return;
    this.resetIfNewRun(ctx.runId);

    const { runtimeStageId, parentRuntimeStageId } = ctx;
    this.noteStage(runtimeStageId, parentRuntimeStageId);
    if (parentRuntimeStageId) {
      this.consumePendingSlot(runtimeStageId, parentRuntimeStageId, /* register */ true);
    }
  }

  /**
   * A branch that throws never fires `onStageExecuted` — without this hook
   * its pending slot would leak and the post-fan-out convergence stage
   * (whose context also chains to the selector) would be misattributed as
   * a branch entry under best-effort (`failFast: false`) fan-outs.
   */
  onError(event: FlowErrorEvent): void {
    const ctx = event.traversalContext;
    if (!ctx) return;
    this.resetIfNewRun(ctx.runId);
    if (ctx.parentRuntimeStageId) {
      // Record the chain AND attribute the failed stage to its decision —
      // the stage RAN (and may have committed partial writes) because the
      // decision chose it; failing afterwards doesn't undo the dependency.
      this.noteStage(ctx.runtimeStageId, ctx.parentRuntimeStageId);
      this.consumePendingSlot(ctx.runtimeStageId, ctx.parentRuntimeStageId, /* register */ true);
    }
  }

  // ── Queries ───────────────────────────────────────────────────────────

  /**
   * Resolve the NEAREST governing decision for an execution step: walks the
   * runtime ancestor chain (the step itself first) until it hits a
   * registered branch entry. `undefined` when the step is not downstream of
   * any recorded decision. A walk that passed a loop's gate (the step that
   * chose the looping branch) does not cross that loop's back-edge; it goes
   * on from the loop's entry (`LoopBackEdges · exitTo`).
   */
  lookup(runtimeStageId: string): ControlDependency | undefined {
    const seen = new Set<string>();
    /** Stage ids the walk passed — not the starting step's: a loop's gate among them means the step left that loop. */
    const passed = new Set<string>();
    let cur: string | undefined = runtimeStageId;
    while (cur !== undefined && !seen.has(cur)) {
      seen.add(cur);
      const deciderId = this.branchEntryToDecision.get(cur);
      if (deciderId !== undefined) {
        const record = this.decisions.get(deciderId);
        const label = record?.fellBack ? `default path: returned ${unknownBranchText(record)}` : record?.ruleLabel;
        return { deciderId, ...(label !== undefined && { label }) };
      }
      if (cur !== runtimeStageId) passed.add(stageIdOf(cur));
      cur = this.loops.exitTo(cur, passed) ?? this.parentOf.get(cur);
    }
    return undefined;
  }

  /** The lookup as a bare function — plug into `causalChain(..., { controlDeps })`. */
  asLookup(): ControlDepLookup {
    return (runtimeStageId) => this.lookup(runtimeStageId);
  }

  /** The attempt-stop decision of a stage execution whose retry series stopped, if it did. */
  getAttemptStop(runtimeStageId: string): ControlDecisionRecord | undefined {
    const record = this.decisions.get(runtimeStageId);
    return record?.kind === 'attempt-stop' ? record : undefined;
  }

  /** All decisions recorded for the current run, in event order — deciders, selectors and attempt stops. */
  getDecisions(): ControlDecisionRecord[] {
    return [...this.decisions.values()];
  }

  /**
   * Current-run control evidence for the native snapshot. Project only the
   * stage identities collected during traversal; never walk the execution tree.
   * Parentless roots cannot have a governing control edge.
   */
  toSnapshot() {
    const dependencies: [string, ControlDependency][] = [];
    for (const runtimeStageId of this.parentOf.keys()) {
      const dependency = this.lookup(runtimeStageId);
      if (dependency) dependencies.push([runtimeStageId, dependency]);
    }
    return {
      name: 'control-dependencies',
      ...(this.captureCoverage &&
        this.captureRunId && {
          capture: {
            version: 1 as const,
            runId: this.captureRunId,
            control: this.captureIntact ? ('captured' as const) : ('partial' as const),
          },
        }),
      data: { decisions: this.getDecisions(), controlDeps: Object.fromEntries(dependencies) },
    };
  }

  /** Reset all state (also happens automatically on runId change). */
  clear(): void {
    this.captureIntact = false;
    this.parentOf.clear();
    this.decisions.clear();
    this.branchEntryToDecision.clear();
    this.pending = [];
    this.consumedSlots.clear();
    this.loops.clear();
  }

  // ── Internals ─────────────────────────────────────────────────────────

  /** Convention 4: a new runId means a new run — reset transient state. */
  private resetIfNewRun(runId: string): void {
    if (runId === this.lastRunId) return;
    this.clear();
    this.lastRunId = runId;
  }

  /** Every executed step: its chain link, and its place in the loops (a parentless root may be a loop target). */
  private noteStage(runtimeStageId: string, parentRuntimeStageId: string | undefined): void {
    if (parentRuntimeStageId) this.parentOf.set(runtimeStageId, parentRuntimeStageId);
    this.loops.noteStage(runtimeStageId, parentRuntimeStageId, this.parentOf);
  }

  /**
   * If `parentRuntimeStageId` is a decider with an unmatched pending slot,
   * consume one. `register` controls whether the stage is recorded as a
   * branch entry (stage executed/errored) — both paths consume the slot so
   * counts stay exact even when a stage produces both events.
   */
  private consumePendingSlot(runtimeStageId: string, parentRuntimeStageId: string, register: boolean): void {
    if (runtimeStageId === parentRuntimeStageId) return; // synthetic self-events
    if (this.consumedSlots.has(runtimeStageId)) return;

    for (let i = 0; i < this.pending.length; i++) {
      const p = this.pending[i];
      if (p.deciderId !== parentRuntimeStageId) continue;

      this.consumedSlots.add(runtimeStageId);
      if (register) this.branchEntryToDecision.set(runtimeStageId, p.deciderId);
      p.remaining--;
      if (p.remaining <= 0) this.pending.splice(i, 1);
      return;
    }
  }
}

/**
 * The decide() rule label that produced the decision: the matched rule
 * mapping to the chosen branch (first matched rule as fallback).
 */
function matchedRuleLabel(evidence: DecisionEvidence | undefined): string | undefined {
  if (!evidence) return undefined;
  const rule =
    evidence.rules.find((r) => r.matched && r.branch === evidence.chosen) ?? evidence.rules.find((r) => r.matched);
  return rule?.label;
}

/** The default branch's declared label, when the decision fell back to it: no rule matched. */
function fellBackLabel(evidence: DecisionEvidence | undefined): string | undefined {
  if (!evidence || evidence.rules.some((r) => r.matched)) return undefined;
  return evidence.defaultLabel;
}
