/**
 * Pause/Resume — serializable checkpoint for long-running or human-in-the-loop flows.
 *
 * A stage pauses through a pausable stage's return value (`addPausableFunction`) or
 * `interrupt(scope, payload)`; `StageRunner` turns either into a thrown PauseSignal.
 * The signal bubbles up through SubflowExecutor → FlowchartTraverser → FlowChartExecutor,
 * each level adding its subflow ID to the path.
 *
 * The checkpoint captures what a resume reads, and the pause's own record —
 * never the run's history (that is `getSnapshot()`'s):
 *   - pausedStageId + subflowPath (+ pausedBy): the cursor
 *   - sharedState + subflowStates: the state at the pause — the root's, and
 *     each subflow's on the pause path
 *   - executionCount + visitCounts: the counters the resumed run continues
 *   - pendingPauses, redactionMarks: waiting siblings, redaction names
 *   - settledFanOuts: what the finished branches gave, where a fork or selector is the last step
 *   - pauseData, answeredQuestions: the question, and what the paused stage was
 *     told before it (an `interrupt()` stage matches each answer to its question)
 *   - pausedExecution, invokerStageId, pausedAt: the record
 *
 * Resume rebuilds the flowchart, restores scope, navigates to the paused stage,
 * injects resumeInput, and continues traversal.
 *
 * Supported topologies: linear, subflow (at any depth — mounted linearly, as a
 * decider or selector branch, or as a fork child), loop, nested subflow in
 * loop, and several parallel siblings pausing in one fan-out (each asks in
 * turn — `FlowchartCheckpoint.pendingPauses`). A chart that is made while a
 * run goes on (a lazy subflow, the chart of one item of an
 * `addParallelForEach`) is made again before the resume starts
 * (`engine/traversal/chartsOnPath.ts`).
 */

import type { AnsweredQuestion } from './answers.js';

// ── PauseSignal ─────────────────────────────────────────────

/**
 * The paused EXECUTION (9.37.0): the run that paused and the paused stage's
 * runtimeStageId in it. Recorded on the checkpoint (and on each queued
 * sibling's pending record) so a resume can LINK to it.
 */
export interface PausedExecution {
  readonly runId: string;
  readonly runtimeStageId: string;
}

/**
 * The redaction a pause carries to the resumed run — NAMES only, never a value
 * (the checkpoint stays real): the keys marked secret for the rest of the run
 * (a per-call `setValue(key, value, true)`, a key the policy redacted whole, a
 * subflow mapper's taint) and the fields a mapper handed to a new key. Resume
 * seeds the resumed run's rule with them, so a copy made before the pause is
 * still masked after it.
 */
export interface RedactionMarks {
  readonly keys: readonly string[];
  /** Key → the field paths a mapper handed it. Absent when none. */
  readonly fields?: Readonly<Record<string, readonly string[]>>;
}

/**
 * What one finished branch of a fan-out gave, in the form a checkpoint stores.
 * A returned value sits in `result`. A thrown `Error` sits in `error`, as data:
 * JSON keeps nothing of an `Error` object, so the resume builds one again with
 * this name, message and code (its stack and other fields do not travel).
 */
export interface SettledBranch {
  /** The branch's id, as in the table of branches. */
  readonly id: string;
  readonly isError: boolean;
  /** What the branch returned, or a thrown value that is not an `Error`. Absent when it gave nothing. */
  readonly result?: unknown;
  readonly error?: { readonly message: string; readonly name?: string; readonly code?: string | number };
  /** The branch ended in a fork or selector itself, so what it gave is a table of branches, held the same way. */
  readonly table?: readonly SettledBranch[];
}

/**
 * A fork or selector with nothing after it gives the TABLE of its branches.
 * When one branch pauses, the others have already ended and never run again, so
 * the pause carries what they gave: the resume needs it to build the table.
 * A per-item step always needs it, for its results (`batch`).
 */
export interface SettledFanOut {
  /** The fork or selector (path-prefixed id, as `pausedStageId`). */
  readonly fanOutId: string;
  /** Path through subflows to the fan-out (as `subflowPath`). */
  readonly subflowPath: readonly string[];
  /** The branches that had ended when the pause was raised, in chart order. */
  readonly branches: readonly SettledBranch[];
  /** Set for a per-item step (`addParallelForEach`): the resume makes the charts of the waiting items again. */
  readonly batch?: PausedBatch;
}

/**
 * A per-item step that waits for an answer. Its charts are made from the items while the run goes on, and the step may
 * not be able to pick the same items again. So the pause carries the items that still wait, and `branches` holds what
 * the finished ones gave: they never run again.
 */
export interface PausedBatch {
  /** How many items the step ran. */
  readonly count: number;
  /** The items that have not ended, each with its place in the list. */
  readonly items: ReadonlyArray<{ readonly index: number; readonly item?: unknown }>;
}

/** True for a well-formed {@link PausedExecution} (two non-empty strings). */
export function isPausedExecution(value: unknown): value is PausedExecution {
  const v = value as { runId?: unknown; runtimeStageId?: unknown } | null | undefined;
  return (
    typeof v?.runId === 'string' && v.runId !== '' && typeof v.runtimeStageId === 'string' && v.runtimeStageId !== ''
  );
}

/**
 * Thrown by `StageRunner` when a stage pauses (a pausable stage's return value,
 * or `interrupt(scope, payload)`) to signal that execution should stop and
 * create a serializable checkpoint.
 *
 * Bubbles up through SubflowExecutor (which prepends subflow ID to path)
 * and is caught by FlowchartTraverser/FlowChartExecutor.
 */
export class PauseSignal extends Error {
  /** The pause payload (the pausable stage's return value or the `interrupt()` payload) — question, reason, metadata. */
  readonly pauseData: unknown;
  /** ID of the stage that paused. */
  readonly stageId: string;
  /**
   * HOW the pause was raised — `'interrupt'` when a stage body called
   * `interrupt(scope, payload)`, absent for the `addPausableFunction`
   * execute/resume path. Set at the stage boundary (`StageRunner`), carried
   * onto the checkpoint, and read by `resume()` to pick the re-entry: an
   * interrupted stage re-runs its OWN function from the top (stages are
   * atomic), a pausable stage runs its `resumeFn`.
   */
  readonly pausedBy?: 'interrupt';
  /** Path through subflows to the paused stage. Built during bubble-up. */
  private _subflowPath: string[];

  /**
   * Invoker context — enriched during bubble-up when a PauseSignal passes
   * through a decider, selector, or fork handler.
   *
   * The invoker is the stage that called executeNode() on the paused child.
   * Captured during traversal (not reconstructed from the tree). (The
   * invoker's `.next` id rode beside it until 9.39.0 as
   * `continuationStageId`; what runs after a resume comes from the chart
   * since 9.28.0, so it is no longer carried.)
   */
  private _invokerStageId?: string;

  /**
   * Subflow scope capture — populated during bubble-up by
   * `SubflowExecutor` right before re-throw. Each entry is one
   * subflow's pre-pause shared state, keyed by the path-prefixed
   * subflow id (matches `subflowPath`).
   *
   * Without this, the nested `SharedMemory` is garbage-collected
   * before the checkpoint is built. On resume, the inner runtime is
   * re-created empty and resume handlers reading pre-pause scope
   * (e.g., an Agent's `scope.history`, `scope.pausedToolCallId`)
   * crash with "X is not iterable" / undefined.
   */
  private _subflowStates: Record<string, Record<string, unknown>> = {};

  /**
   * Pauses that PARALLEL SIBLINGS raised in the same fan-out as this one,
   * waiting their turn (9.28.0). Recorded by `ChildrenExecutor` when more
   * than one child of a fork (or more than one selected branch) pauses: the
   * first pause is the one that is asked, the others ride here instead of
   * being dropped. Each path is relative to where the signal currently is
   * and grows with it — `prependSubflow` prepends to every entry too.
   */
  private _pendingPauses: MutablePendingPause[] = [];

  /**
   * What the finished branches gave, for every fan-out this pause passed
   * through whose value is the table of its branches; innermost first. Paths
   * are relative to where the signal is, like the pending pauses'.
   */
  private _settledFanOuts: MutableSettledFanOut[] = [];

  /**
   * WHICH execution paused — its runtimeStageId stamped once at the stage
   * boundary (`StageRunner`), its run added when the checkpoint is built
   * (`completeExecution`), or both carried over for a queued sibling.
   */
  private _pausedExecution?: { runtimeStageId: string; runId?: string };

  /** The paused execution's idempotency key (P3) — a touching stage's, stamped once at the stage boundary. */
  private _idempotencyKey?: string;

  /**
   * What the paused stage was already told (`FlowchartCheckpoint.answeredQuestions`). Set once, at the stage boundary.
   * Only a stage a resume just ran has any, and that one is always asked first, so in a checkpoint the engine wrote a
   * waiting sibling carries none.
   */
  answeredQuestions: readonly AnsweredQuestion[] = [];

  constructor(data: unknown, stageId: string, pausedBy?: 'interrupt') {
    super('Execution paused');
    this.name = 'PauseSignal';
    this.pauseData = data;
    this.stageId = stageId;
    if (pausedBy) this.pausedBy = pausedBy;
    this._subflowPath = [];
    // PauseSignal is control flow, not a real error — stack trace has no diagnostic value.
    this.stack = '';
  }

  get subflowPath(): readonly string[] {
    return this._subflowPath;
  }

  /** The paused execution (its run and `[path/]stageId#N`), once both are known. */
  get pausedExecution(): PausedExecution | undefined {
    const e = this._pausedExecution;
    return e?.runId !== undefined ? { runId: e.runId, runtimeStageId: e.runtimeStageId } : undefined;
  }

  /**
   * Record which EXECUTION paused. First stamp wins: the signal bubbles
   * through outer boundaries that must not overwrite it. The stage boundary
   * knows only the runtimeStageId; a queued sibling raised again on resume
   * carries both (it paused in an EARLIER run).
   */
  stampExecution(runtimeStageId: string, runId?: string): void {
    if (this._pausedExecution !== undefined || !runtimeStageId) return;
    this._pausedExecution = { runtimeStageId, ...(runId !== undefined && { runId }) };
  }

  /**
   * The idempotency key the paused execution ran under (P3) — a touching stage's. It rides the checkpoint so the
   * resume re-runs the stage (or its `resumeFn`) under the SAME key: the input its rule read does not cross a
   * resume. First stamp wins.
   */
  get idempotencyKey(): string | undefined {
    return this._idempotencyKey;
  }

  stampIdempotencyKey(key: string | undefined): void {
    if (this._idempotencyKey === undefined && key !== undefined) this._idempotencyKey = key;
  }

  /**
   * Name the run for every pause on this signal that paused in it — this one
   * and its queued siblings that do not already carry a run (a sibling raised
   * again on resume keeps the run it paused in). Called once, when the
   * checkpoint is built.
   */
  completeExecution(runId: string): void {
    if (this._pausedExecution && this._pausedExecution.runId === undefined) this._pausedExecution.runId = runId;
    for (const pending of this._pendingPauses) {
      if (pending.pausedExecution && pending.pausedExecution.runId === undefined) {
        pending.pausedExecution = { runtimeStageId: pending.pausedExecution.runtimeStageId, runId };
      }
    }
  }

  /**
   * Prepend a subflow ID to the path (called during bubble-up). The pending
   * sibling pauses ride the same boundary, so their paths grow with it.
   */
  prependSubflow(subflowId: string): void {
    this._subflowPath.unshift(subflowId);
    for (const fanOut of this._settledFanOuts) fanOut.subflowPath.unshift(subflowId);
    for (const pending of this._pendingPauses) {
      pending.subflowPath.unshift(subflowId);
      for (const fanOut of pending.settledFanOuts ?? []) fanOut.subflowPath.unshift(subflowId);
    }
  }

  /**
   * This pause left a fan-out whose finished branches gave this. Copied in: the signal owns the entry.
   *
   * One entry per fan-out, the first one added: a branch that loops back above its own fan-out leaves that fan-out
   * once per pass, and the checkpoint must not grow with the passes. The last pass is innermost, so it is kept.
   */
  addSettledFanOut(fanOut: SettledFanOut): void {
    if (!this._settledFanOuts.some((held) => isSameFanOut(held, fanOut))) this._settledFanOuts.push(ownFanOut(fanOut));
  }

  /** What the finished branches gave, one entry per fan-out this pause passed through (innermost first). */
  get settledFanOuts(): readonly SettledFanOut[] {
    return this._settledFanOuts;
  }

  /**
   * Queue a parallel sibling's pause behind this one (its path relative to
   * this signal's current level). Copied in: the entry is owned by the
   * signal from here on.
   */
  addPendingPause(pause: PendingPause): void {
    this._pendingPauses.push({
      pausedStageId: pause.pausedStageId,
      subflowPath: [...pause.subflowPath],
      subflowStates: { ...pause.subflowStates },
      ...(pause.pauseData !== undefined && { pauseData: pause.pauseData }),
      ...(pause.pausedBy && { pausedBy: pause.pausedBy }),
      ...(pause.pausedExecution &&
        typeof pause.pausedExecution.runtimeStageId === 'string' && { pausedExecution: { ...pause.pausedExecution } }),
      ...(pause.idempotencyKey !== undefined && { idempotencyKey: pause.idempotencyKey }),
      ...(pause.settledFanOuts?.length && { settledFanOuts: pause.settledFanOuts.map(ownFanOut) }),
    });
  }

  /**
   * Parallel siblings' pauses waiting behind this one, in the order they will
   * be asked. In flight, a sibling that paused in THIS run carries only its
   * runtimeStageId; `completeExecution` (at checkpoint build) adds the run.
   */
  get pendingPauses(): readonly PendingPause[] {
    return this._pendingPauses as readonly PendingPause[];
  }

  /**
   * This pause as a {@link PendingPause} — what `ChildrenExecutor` queues
   * behind a sibling's pause when both paused in one fan-out.
   */
  toPendingPause(): PendingPause {
    // In flight (see `pendingPauses`): the run is added at checkpoint build.
    return <PendingPause>{
      pausedStageId: this.stageId,
      subflowPath: [...this._subflowPath],
      subflowStates: { ...this._subflowStates },
      ...(this.pauseData !== undefined && { pauseData: this.pauseData }),
      ...(this.pausedBy && { pausedBy: this.pausedBy }),
      ...(this._pausedExecution && { pausedExecution: { ...this._pausedExecution } }),
      ...(this._idempotencyKey !== undefined && { idempotencyKey: this._idempotencyKey }),
      ...(this._settledFanOuts.length > 0 && { settledFanOuts: this._settledFanOuts }),
    };
  }

  /** The stage that invoked the paused child (decider, selector, fork). */
  get invokerStageId(): string | undefined {
    return this._invokerStageId;
  }

  /**
   * Stamp the invoker context during bubble-up.
   * Called by decider/selector/fork handlers when catching a child's PauseSignal.
   * First invoker wins (innermost) — subsequent calls are no-ops.
   */
  setInvoker(invokerStageId: string): void {
    if (!this._invokerStageId) this._invokerStageId = invokerStageId;
  }

  /**
   * Capture a subflow's isolated SharedMemory at the moment its
   * traversal threw. Called by `SubflowExecutor` once per subflow
   * boundary on the bubble-up path. Each capture is keyed by the
   * path-prefixed subflow id (the same id used in `subflowPath`).
   *
   * Innermost-first: a deep `Sequence(Agent(...))` pause captures the
   * agent's subflow first, then its parent's, all the way to the root
   * mount. The full nest survives into `checkpoint.subflowStates`.
   */
  captureSubflowScope(subflowId: string, state: Record<string, unknown>): void {
    // Defensive shallow clone so later mutations on the source don't
    // bleed into the captured snapshot. Deep cloning is the consumer's
    // responsibility (the resume target may not even be on this
    // process); SharedMemory values are conventionally JSON-friendly.
    this._subflowStates[subflowId] = { ...state };
  }

  /** Captured subflow scopes (read-only view). */
  get subflowStates(): Readonly<Record<string, Record<string, unknown>>> {
    return this._subflowStates;
  }
}

// ── PendingPause ────────────────────────────────────────────

/**
 * A pause a PARALLEL SIBLING of the paused stage raised in the same fan-out —
 * two children of one fork (or two selected branches of one selector) that
 * both paused (9.28.0). Only one pause is asked at a time: the checkpoint's
 * own (`pausedStageId`), then each of these in turn, with the fan-out's join
 * running only once every child is done.
 *
 * Everything needed to raise the sibling's pause again later WITHOUT re-running
 * the sibling: its stage, its path, its captured subflow state, its question.
 *
 * @example
 * ```typescript
 * // A fork whose two children both ask: the first checkpoint asks c1 and
 * // carries c2's pause; resuming it finishes c1, then pauses with c2's
 * // question; resuming THAT finishes c2 and runs the join.
 * const cp = executor.getCheckpoint()!;
 * cp.pausedStageId;                  // 'c1/ask'
 * cp.pendingPauses?.[0].pausedStageId; // 'c2/ask'
 * ```
 */
export interface PendingPause {
  /** The sibling's paused stage (path-prefixed id, as `pausedStageId`). */
  readonly pausedStageId: string;
  /** Path through subflows to the sibling's paused stage (as `subflowPath`). */
  readonly subflowPath: readonly string[];
  /**
   * The sibling's own subflow captures — the subflows on ITS path below the
   * fan-out. The subflows above the fan-out are shared with the checkpoint's
   * own pause and are captured again when this pause is raised.
   */
  readonly subflowStates: Record<string, Record<string, unknown>>;
  /** The sibling's question (as `pauseData`). */
  readonly pauseData?: unknown;
  /** How the sibling paused (as `pausedBy`). */
  readonly pausedBy?: 'interrupt';
  /** Which execution the sibling paused in (as `pausedExecution`, 9.37.0) — kept so its own resume links to it. */
  readonly pausedExecution?: PausedExecution;
  /** The idempotency key the sibling's execution ran under (as `idempotencyKey`, 10.1). */
  readonly idempotencyKey?: string;
  /** What the finished branches gave in the fan-outs on the sibling's OWN path (as `settledFanOuts`). */
  readonly settledFanOuts?: readonly SettledFanOut[];
}

/**
 * The signal's own copy of a pending pause. Its `pausedExecution` may still
 * lack the run (a sibling that paused in THIS run) until `completeExecution`.
 */
type MutablePendingPause = Omit<PendingPause, 'subflowPath' | 'pausedExecution' | 'settledFanOuts'> & {
  subflowPath: string[];
  pausedExecution?: { runtimeStageId: string; runId?: string };
  settledFanOuts?: MutableSettledFanOut[];
};

/** The signal's own copy of a settled fan-out: its path grows as the signal bubbles up. */
type MutableSettledFanOut = Omit<SettledFanOut, 'subflowPath'> & { subflowPath: string[] };

function ownFanOut({ fanOutId, subflowPath, branches, batch }: SettledFanOut): MutableSettledFanOut {
  return { fanOutId, subflowPath: [...subflowPath], branches: [...branches], ...(batch && { batch }) };
}

/** Whether two entries name one fan-out: its id and the way to it. */
export function isSameFanOut(
  a: Pick<SettledFanOut, 'fanOutId' | 'subflowPath'>,
  b: Pick<SettledFanOut, 'fanOutId' | 'subflowPath'>,
): boolean {
  return (
    a.fanOutId === b.fanOutId &&
    a.subflowPath.length === b.subflowPath.length &&
    a.subflowPath.every((segment, i) => segment === b.subflowPath[i])
  );
}

// ── PauseResult ─────────────────────────────────────────────

/**
 * Returned by a pausable stage's execute/resume function to signal pause.
 *
 * @example
 * ```typescript
 * execute: async (scope) => {
 *   scope.orderId = '123';
 *   return { pause: true, data: { question: 'Approve order 123?' } };
 * }
 * ```
 */
export interface PauseResult {
  readonly pause: true;
  /** Data to include in the checkpoint — question, reason, metadata. */
  readonly data?: unknown;
}

// ── FlowchartCheckpoint ─────────────────────────────────────

/**
 * Serializable checkpoint — everything needed to resume a paused flowchart,
 * and nothing a resume never reads.
 *
 * LEAN (format 2): its size is the STATE's, never the run's length. The cursor
 * is `pausedStageId` + `subflowPath`; the state is `sharedState` plus the
 * captures of the subflows on that path (`subflowStates`). The run's history —
 * the execution tree, the finished subflows' results, the commit log — is not
 * here: read it from `executor.getSnapshot()` before `resume()` (format 1
 * carried `executionTree` and `subflowResults`; no resume read them).
 *
 * JSON-safe: no functions, no class instances, no SDK clients.
 * Store anywhere: Redis, Postgres, localStorage, a file.
 *
 * @example
 * ```typescript
 * const checkpoint = executor.getCheckpoint(); // after pause
 * await redis.set(`session:${id}`, JSON.stringify(checkpoint));
 *
 * // Resume (hours later, possibly different server)
 * const checkpoint = JSON.parse(await redis.get(`session:${id}`));
 * const executor = new FlowChartExecutor(chart);
 * await executor.resume(checkpoint, { approved: true });
 * ```
 */
export interface FlowchartCheckpoint {
  /** Paused root-leg observation only. No history/recorder data or storage acknowledgement is included. */
  readonly capture?: import('../capture/readSources.js').NativeCaptureObservation;
  /**
   * The checkpoint FORMAT: `2`, the lean checkpoint (`1` from 9.39.0; absent
   * before). `resume()` reads every older one through the one upcaster
   * (`pause/record.ts · upcastCheckpoint`), which drops what later formats
   * dropped — format 1's `executionTree` and `subflowResults`, the legacy
   * `continuationStageId` — none of which a resume ever read. A version this
   * release does not know is refused.
   */
  readonly checkpointVersion?: 2;

  /** Scope state at the pause point — all shared memory key/values. */
  readonly sharedState: Record<string, unknown>;

  /** ID of the stage that paused. Used by resume() to find the node in the graph. */
  readonly pausedStageId: string;

  /**
   * The paused EXECUTION (9.37.0): the run that paused and the paused stage's
   * runtimeStageId in it (the id its `onPause` event and its commit carry).
   * Read by `resume()` into the `onResume` event's `traversalContext.resumedFrom`
   * link — never used to plan the re-entry. Absent on an older checkpoint,
   * which then resumes without a link.
   */
  readonly pausedExecution?: PausedExecution;

  /**
   * The idempotency key the paused execution ran under (10.1) — present only when the paused stage `touches` an
   * outside system with a key rule. `resume()` re-runs the stage (or runs its `resumeFn`) under THIS key, never a
   * recomputed one: the input the rule read does not cross a resume, and a different key on the re-run would make
   * the outside system apply the effect twice. A real value, like `sharedState` — no redaction policy touches the
   * checkpoint. A malformed one is refused at `resume()`.
   */
  readonly idempotencyKey?: string;

  /** Path through subflows to the paused stage (e.g., ['sf-payment', 'sf-validation']).
   *  Empty array when paused at the top level. */
  readonly subflowPath: readonly string[];

  /** The pause payload (the pausable stage's return value or the `interrupt()` payload) — question, reason, metadata. */
  readonly pauseData?: unknown;

  /**
   * HOW the pause was raised. `'interrupt'` means a stage body called
   * `interrupt(scope, { reason, expects? })` and `pauseData` IS that payload;
   * absent means the `addPausableFunction` execute/resume path (every
   * checkpoint written before 9.14.0 omits it, which is exactly right).
   *
   * `resume()` reads this to pick the re-entry, and the two differ by law:
   * an interrupted stage RE-RUNS ITS OWN FUNCTION FROM THE TOP (stages are
   * atomic — the answer comes back out of the `interrupt()` call), while a
   * pausable stage runs its separate `resumeFn`. A pausable stage that
   * interrupts runs `execute` again, and pauses on what it then returns.
   */
  readonly pausedBy?: 'interrupt';

  /**
   * The answers the paused stage was already given, in the order they came.
   * Present when the stage asks a second question: the resume runs the stage from its top, and each of these questions
   * gets its own answer back instead of the new one. Real values in full, like
   * `sharedState`: they count towards the checkpoint's size, and must be
   * JSON-safe to store it as JSON.
   */
  readonly answeredQuestions?: readonly AnsweredQuestion[];

  /**
   * Subflow scope capture — one entry per subflow boundary on the path
   * to the paused stage. Keyed by path-prefixed subflow id (matches
   * `subflowPath` entries). Each value is the subflow's pre-pause
   * shared state.
   *
   * Always present (empty `{}` for root-level pauses where no subflows
   * were entered). On resume, `SubflowExecutor` seeds each nested runtime
   * on the path from this map — ONCE, on its first entry, in place of the
   * inputMapper's values (the mapper still runs, for the stages' read-only
   * args) — so resume handlers see pre-pause scope across same-executor AND
   * cross-executor restarts. Only the subflows ON `subflowPath` read it.
   */
  readonly subflowStates: Record<string, Record<string, unknown>>;

  /**
   * The shared execution counter at the moment of pause — the number of stages
   * executed so far this run. Resume seeds it so post-resume `runtimeStageId`s
   * (`stageId#executionIndex`) keep climbing and never collide with pre-pause
   * ones, which is what the whole event-correlation model rests on.
   *
   * Optional for backward compatibility: a checkpoint persisted before this
   * field existed (older Redis/Postgres rows) still validates and resumes with
   * the previous (counter-restarting) behavior.
   */
  readonly executionCount?: number;

  /**
   * Per-`stageId` loop visit counts at the moment of pause. Resume seeds them
   * so `TraversalContext.loopIteration` stays continuous across the pause (a
   * mid-loop resume keeps counting up, not restarting at 0) and the
   * ContinuationResolver iteration budget is not silently refilled.
   *
   * Optional for the same backward-compatibility reason as `executionCount`.
   */
  readonly visitCounts?: Readonly<Record<string, number>>;

  /** Stage that invoked the paused child (decider, selector, fork). Absent for linear pauses. */
  readonly invokerStageId?: string;

  /**
   * Pauses raised by PARALLEL SIBLINGS of the paused stage in the same
   * fan-out, waiting their turn (9.28.0) — see {@link PendingPause}. Absent
   * when only one child paused (every checkpoint before 9.28.0 omits it, and
   * resumes exactly as before). Resuming this checkpoint finishes the paused
   * stage's child, then pauses again with the first of these; the fan-out's
   * join runs once every child is done.
   */
  readonly pendingPauses?: readonly PendingPause[];

  /**
   * What the finished branches gave, for every fork or selector around the
   * paused stage that has nothing after it (see {@link SettledFanOut}). Such a
   * fan-out gives the table of its branches, to the caller or to an
   * `outputMapper`, and the finished branches do not run again. Real values in
   * full, like `sharedState`, so a branch's returned value must be JSON-safe to
   * store the checkpoint as JSON. Absent when no such fan-out was left, and in
   * a checkpoint of an older release: its resume gives the resumed branch's own
   * value, as before.
   */
  readonly settledFanOuts?: readonly SettledFanOut[];

  /**
   * The redaction marks of the paused run — NAMES only (see
   * {@link RedactionMarks}). Absent when the run marked nothing (no policy
   * and no per-call mark, or an older checkpoint): the resumed run then starts
   * from its policy alone.
   */
  readonly redactionMarks?: RedactionMarks;

  /** Timestamp of when the pause occurred. */
  readonly pausedAt: number;
}

// ── PausableHandler ─────────────────────────────────────────

/**
 * Handler for a pausable stage — has two phases: execute and resume.
 *
 * `execute` runs the first time. Return any non-void value to pause (that value
 * becomes the checkpoint's `pauseData`); return void/undefined to continue normally.
 * `resume` runs when the flowchart is resumed. It receives the resume input.
 *
 * Both phases receive the same scope. After execute pauses, the scope state
 * is preserved in the checkpoint. On resume, the scope is restored before
 * calling resume.
 *
 * @example
 * ```typescript
 * .addPausableFunction('ApproveOrder', {
 *   execute: async (scope) => {
 *     scope.orderId = '123';
 *     scope.amount = 299;
 *     return { question: `Approve $${scope.amount} refund?` };
 *   },
 *   resume: async (scope, input) => {
 *     scope.approved = input.approved;
 *     scope.approver = input.approver;
 *   },
 * }, 'approve-order', 'Manager approval gate')
 *
 * // Later — resume with human's answer
 * await executor.resume(checkpoint, { approved: true, approver: 'Jane' });
 * ```
 */
export interface PausableHandler<TScope = any, TInput = unknown, TPauseData = unknown> {
  /**
   * Runs first. What it returns is the question, and the run stops. When it returns nothing, the run goes on.
   *
   * First-run phase. Return data to pause, or void/undefined to continue normally.
   *
   * Any non-void return value becomes the `pauseData` in the checkpoint.
   * The consumer defines the `TPauseData` type — the FE uses it to render
   * the right UI (form fields, approval buttons, etc.).
   *
   * @example
   * ```typescript
   * // TPauseData = { question: string; riskLevel: string }
   * const handler: PausableHandler<MyState, { approved: boolean }, { question: string; riskLevel: string }> = {
   *   execute: async (scope) => {
   *     return { question: `Approve order ${scope.orderId}?`, riskLevel: 'high' };
   *   },
   *   resume: async (scope, input) => {
   *     scope.approved = input.approved;
   *   },
   * };
   * ```
   */
  execute: (scope: TScope) => Promise<TPauseData | void> | TPauseData | void;
  /**
   * Runs when the answer is there, and gets it.
   *
   * Resume phase. Called with the resume input when execution continues.
   *
   * The scope is restored from the checkpoint's `sharedState`. Writes during
   * `resume` are committed and visible to subsequent stages.
   */
  resume: (scope: TScope, input: TInput) => Promise<void> | void;
}

// ── Type guard ──────────────────────────────────────────────

/** Check if a value is a PauseResult (stage wants to pause). */
export function isPauseResult(value: unknown): value is PauseResult {
  return typeof value === 'object' && value !== null && (value as PauseResult).pause === true;
}

/** Check if an error is a PauseSignal. Uses instanceof + name brand fallback for cross-realm safety. */
export function isPauseSignal(error: unknown): error is PauseSignal {
  // Total: a Proxy whose `getPrototypeOf` trap throws (or a revoked Proxy)
  // is not a signal — the engine's catch blocks ask this first, and must
  // not trade the stage's thrown value for the trap's error.
  try {
    return (
      error instanceof PauseSignal ||
      (error instanceof Error &&
        error.name === 'PauseSignal' &&
        Object.prototype.hasOwnProperty.call(error, 'pauseData') &&
        Object.prototype.hasOwnProperty.call(error, 'stageId'))
    );
  } catch {
    return false;
  }
}
