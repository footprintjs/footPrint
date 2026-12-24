/**
 * ResumeEntry — the resume's ONE-SHOT re-entry (M2, pause/resume).
 *
 * A resume has to get back to a stage in the middle of a chart. It does that
 * with a small synthetic structure: a stand-in for the paused stage (the
 * stage's own node with its function swapped for the resume half — or, for an
 * `interrupt()` pause, for its own function with the answer deposited), and,
 * for a pause inside subflows, the checkpoint's capture of each subflow's
 * state on the way down.
 *
 * THE LAW: that structure is used EXACTLY ONCE, for the re-entry. The stand-in
 * is where the resumed traversal STARTS (or where the leaf subflow's traversal
 * starts) — it is never a node any id can resolve to. Each subflow on the pause
 * path takes its seed and its entry point on its FIRST entry and never again.
 * After that the run belongs to the real chart: every loop target, every later
 * subflow entry (real root, inputMapper runs), every re-visit of the paused
 * stage (which pauses again) resolves against the chart as built.
 *
 * ONE RULE AT EVERY LEVEL — what runs after the entry. On the original run,
 * whatever DISPATCHED the paused stage (or the mount of the next subflow on
 * the path) — a decider, a selector, a fork — ran its own continuation once
 * that child's chain ended: the decider's `next`, the fork's join. A resume
 * enters AT the child, so that continuation must be carried. It is read from
 * the CHART, level by level — never from the checkpoint, so an edited
 * checkpoint cannot redirect a run — and it lands at the level it belongs to:
 * a top-level decider's `next` runs at the top level, after the subflow's
 * outputMapper, not inside the subflow.
 *
 *   • A DECIDER runs its branch in its own place, so its `next` is attached
 *     where the child's chain ends (`{ ...child, next: decider.next }` for a
 *     chart the builder made).
 *   • A FORK or a SELECTOR gives each branch a place of its own: a namespace
 *     to write in, and a `$break` that ends the branch alone. The entry is
 *     then the branch only, and `ResumedBranch` says where it runs and what
 *     follows each fan-out around it (`resumedBranch.ts`).
 *
 * PARALLEL SIBLINGS THAT PAUSED TOO (9.28.0). When two children of one
 * fan-out paused, the checkpoint asks the first and carries the others
 * (`FlowchartCheckpoint.pendingPauses`). At that fan-out's level the entry is
 * the child's own chain only — no join — and once it ends, the next sibling's
 * pause is raised again as it was (its question, its captured state), without
 * re-running anything. The join runs only when the last sibling is resumed.
 *
 * A FAN-OUT WITH NOTHING AFTER IT gives the table of its branches. The entry is
 * one branch, so the level that re-enters it builds the table, from what the
 * checkpoint says the finished branches gave (`FlowchartCheckpoint.settledFanOuts`,
 * `branchTables.ts`).
 *
 * Before 9.28.0 the structure stayed in force for the whole resumed run — the
 * traversal was ROOTED at the stand-in (so a loop back to the paused id re-ran
 * the resume half, and a loop target upstream of the resume point was
 * unreachable: one stage ran, then the run ended silently), and the leaf
 * subflow's root was SWAPPED for the stand-in in the subflow dictionary (so a
 * later entry into it would re-run the resume half on a stale seed).
 *
 * @example
 * ```typescript
 * // What FlowChartExecutor.resume() builds for a pause at 'sf-a/sf-b/ask'
 * // (subflowPath ['sf-a', 'sf-a/sf-b']), 'sf-a/sf-b' mounted as a decider
 * // branch inside sf-a whose decider continues to 'sf-a/after':
 * const entry = ResumeEntry.plan({ root, subflows, path, captures, standIn });
 * entry.start;                     // the top-level mount of 'sf-a'
 * entry.enterSubflow('sf-a');      // { seed: sf-a's capture, entry: { ...mount of 'sf-a/sf-b', next: sf-a/after } }
 * entry.enterSubflow('sf-a/sf-b'); // { seed: sf-b's capture, entry: the stand-in }
 * entry.enterSubflow('sf-a/sf-b'); // undefined — a later entry is an ordinary one
 * ```
 *
 * A pause two (or more) subflows deep therefore re-enters each outer subflow
 * AT the mount of the next one — the outer subflow's stages before that mount
 * do not run again (they did before 9.28.0). The one exception is a degraded
 * checkpoint missing an outer subflow's capture: that subflow re-runs from its
 * root with its inputMapper (its earlier stages recompute what the capture
 * would have held), exactly as 9.27.0 did.
 */

import { AnswerRefusal } from '../../pause/answerRefusal.js';
import { decodePendingPauses } from '../../pause/record.js';
import type { PendingPause, SettledFanOut } from '../../pause/types.js';
import { isPausedExecution, isSameFanOut, PauseSignal } from '../../pause/types.js';
import { type StageNode, copyStageNode } from '../graph/StageNode.js';
import type { BranchChart } from '../types.js';
import { openBatch } from './batchItem.js';
import { type OpenBranchTable, ResumedBranchTables } from './branchTables.js';
import type { ResumedBranch, ResumedFanOut, ResumedJoin } from './resumedBranch.js';

/**
 * A parallel sibling's pause, queued at the level of its fan-out: raised
 * again there once the resumed child's chain ends (see {@link raiseQueuedPause}).
 */
export interface QueuedPause {
  /** The sibling's pause as the checkpoint carries it — its path from the top. */
  readonly pause: PendingPause;
  /** How many subflows deep the fan-out sits (0 = the top level). */
  readonly level: number;
  /** The sibling's paused stage's name, for the `onPause` event. */
  readonly stageName: string;
}

/** One subflow boundary on the way back to a paused stage. */
export interface ResumeHop<TOut = any, TScope = any> {
  /** The path-prefixed subflow id (a `FlowchartCheckpoint.subflowPath` entry). */
  readonly subflowId: string;
  /**
   * The subflow's state at the pause (`checkpoint.subflowStates[subflowId]`).
   * Seeds the nested runtime INSTEAD of the inputMapper's values — the capture
   * already holds the post-input, pre-pause memory (the inputMapper still
   * runs, for the stages' read-only args only). Absent when the checkpoint
   * holds no capture for this subflow; the inputMapper then seeds it, as on
   * any entry.
   */
  readonly seed?: Record<string, unknown>;
  /**
   * Where this subflow's traversal starts on the re-entry: the mount of the
   * next subflow on the path, or — on the last hop — the paused stage's
   * stand-in, each with its decider's continuation attached (see the
   * module doc). Absent: the subflow's own root — a seed-only hop (see
   * {@link ResumeEntry.fromCaptures}), or an outer subflow whose capture the
   * checkpoint lacks.
   */
  readonly entry?: StageNode<TOut, TScope>;
  /** Set when `entry` is inside a branch of a fork or selector: where it runs, and what follows. */
  readonly branch?: ResumedBranch<TOut, TScope>;
  /**
   * Pauses of parallel siblings whose fan-out sits in THIS subflow, raised in
   * order once `entry`'s chain ends (the first is raised, the rest wait
   * behind it). Absent when no sibling is waiting here.
   */
  readonly pendingPauses?: readonly QueuedPause[];
  /** The tables of branches this subflow's walk must still build. Absent when none is. */
  readonly branchTables?: ResumedBranchTables;
}

export class ResumeEntry<TOut = any, TScope = any> {
  /**
   * Where the resumed TOP-LEVEL traversal starts: the stand-in (a top-level
   * pause) or the mount of the first subflow on the path — each with its
   * decider's continuation attached. `undefined` for a seed-only entry —
   * the traversal starts at its root.
   */
  readonly start: StageNode<TOut, TScope> | undefined;
  /** Set when `start` is inside a branch of a fork or selector of the TOP level. */
  readonly startBranch: ResumedBranch<TOut, TScope> | undefined;
  /** Sibling pauses whose fan-out sits at the TOP level — raised once `start`'s chain ends. */
  readonly startPendingPauses: readonly QueuedPause[] | undefined;
  /** The tables of branches the TOP level must still build. */
  readonly startBranchTables: ResumedBranchTables | undefined;
  /**
   * How many stage executions the resumed run makes before the stand-in runs
   * — one per subflow on the path, each entered at its mount — so the
   * executor's `onResume` names the stand-in's own `runtimeStageId`.
   * `undefined` when it cannot be known before the run: an outer subflow
   * missing its capture re-runs from its root.
   */
  readonly stepsBeforeStandIn: number | undefined;
  /** The answers that steps of this resumed run refused. One for the whole run: nested traversers share this entry. */
  readonly refusal = new AnswerRefusal();
  /** Hops not taken yet, by subflow id. A hop leaves this map when it is taken. */
  private readonly pending: Map<string, ResumeHop<TOut, TScope>>;
  /** Lazy charts loaded for the plan and not taken yet, by their mount's subflow id. */
  private readonly lazyCharts: Map<string, BranchChart>;

  private constructor(
    start: StageNode<TOut, TScope> | undefined,
    hops: readonly ResumeHop<TOut, TScope>[],
    startPendingPauses?: readonly QueuedPause[],
    stepsBeforeStandIn?: number,
    startBranchTables?: ResumedBranchTables,
    startBranch?: ResumedBranch<TOut, TScope>,
    lazyCharts?: ReadonlyMap<string, BranchChart>,
  ) {
    this.start = start;
    this.startBranch = startBranch;
    this.startPendingPauses = startPendingPauses;
    this.startBranchTables = startBranchTables;
    this.stepsBeforeStandIn = stepsBeforeStandIn;
    this.pending = new Map(hops.map((hop) => [hop.subflowId, hop]));
    this.lazyCharts = new Map(lazyCharts);
  }

  /**
   * Plan the re-entry of a paused chart. Every mount on the path, every
   * dispatcher continuation and every waiting sibling is resolved HERE,
   * against the chart as built, before a single stage runs — so a checkpoint
   * whose path the chart cannot walk is refused up front instead of resuming
   * into the wrong shape.
   *
   * @param args - `root` and `subflows`: the chart as built
   *   (`FlowChart.root`, `FlowChart.subflows`); `path`:
   *   `checkpoint.subflowPath`, outermost first; `captures`:
   *   `checkpoint.subflowStates` (a detached copy); `standIn`: the node that
   *   runs the resume half — the paused stage's own node, function swapped
   *   (its continuation is attached here); `pendingPauses`:
   *   `checkpoint.pendingPauses` (a detached copy); `settledFanOuts`:
   *   `checkpoint.settledFanOuts` (a detached copy); `lazyCharts`: the lazy
   *   charts already in `subflows`, by their mount's subflow id
   *   (`traversal/chartsOnPath.ts`), for the resumed run to use;
   *   `openedBatches`: the items that wait in a per-item step, as mounts, by
   *   that step's node (the same file makes them).
   * @throws when a subflow on the path is missing, mounted more than once, or
   *   its mount cannot be reached from the enclosing graph; or when a pending
   *   pause is malformed or is not a parallel sibling of the paused stage
   */
  static plan<TOut, TScope>(args: {
    root: StageNode<TOut, TScope>;
    subflows: Record<string, { root: StageNode<TOut, TScope> }> | undefined;
    path: readonly string[];
    captures: Record<string, Record<string, unknown>> | undefined;
    standIn: StageNode<TOut, TScope>;
    pendingPauses?: readonly PendingPause[];
    settledFanOuts?: readonly SettledFanOut[];
    lazyCharts?: ReadonlyMap<string, BranchChart>;
    openedBatches?: OpenedBatches<TOut, TScope>;
  }): ResumeEntry<TOut, TScope> {
    const { root, subflows, path, captures, standIn, settledFanOuts = [] } = args;
    const chart = new ChartIndex<TOut, TScope>(args.openedBatches);

    // 1. Walk the path: the graph of every level, the mount of every subflow.
    const graphs: StageNode<TOut, TScope>[] = [root];
    const mounts: StageNode<TOut, TScope>[] = [];
    for (let i = 0; i < path.length; i++) {
      const subflowId = path[i];
      mounts.push(chart.onlyMount(graphs[i], subflowId, i === 0 ? 'the flowchart' : `subflow '${path[i - 1]}'`));
      // Own entries only: a path segment is data from a stored checkpoint,
      // and `'__proto__'` must not resolve through the prototype chain.
      const definition = ownEntry(subflows, subflowId);
      if (!definition) {
        throw new Error(
          `Cannot resume: subflow '${subflowId}' is not registered in the flowchart. ` +
            'The chart may have changed since the checkpoint was created.',
        );
      }
      graphs.push(definition.root);
    }
    const leafLevel = path.length;
    // The paused stage's REAL node — whose dispatcher the stand-in's
    // continuation comes from. (The executor already found it; a direct
    // caller's stand-in that is not in the leaf graph simply has none.)
    const paused = chart.stage(graphs[leafLevel], standIn.id);

    // 2. Queue every waiting sibling pause at the level of its fan-out.
    const queues = queueSiblingPauses(args.pendingPauses, { chart, subflows, root, path, graphs, mounts, paused });

    // 3. The one-shot entry of every level: the child, then its decider's
    //    continuation; and the branch it is in, when a fan-out is around it.
    const childAt = (level: number) => (level < leafLevel ? mounts[level] : paused);
    const entryAt = (level: number): StageNode<TOut, TScope> => {
      const child = childAt(level);
      const replacement = level < leafLevel ? mounts[level] : standIn;
      return child ? chart.entry(graphs[level], child, replacement) : replacement;
    };
    const branchAt = (level: number): ResumedBranch<TOut, TScope> | undefined => {
      const child = childAt(level);
      return child && chart.branch(graphs[level], child);
    };
    const tablesAt = (level: number): ResumedBranchTables | undefined => {
      const child = childAt(level);
      const waiting = queues[level]?.pauses.map(({ pause }) => pause.subflowPath[level]);
      const open = child && chart.openTables(graphs[level], child, path.slice(0, level), settledFanOuts, waiting);
      return open && new ResumedBranchTables(open, queues[level]?.fanOut.id);
    };
    // 4. The hops. A subflow with no capture is entered at its ROOT with its
    //    inputMapper (its earlier stages recompute what the capture held) —
    //    except the leaf, whose entry is always the stand-in: re-running it
    //    from its root would ask again and lose the answer.
    const hops: ResumeHop<TOut, TScope>[] = [];
    let everyLevelAtItsEntry = true;
    for (let i = 0; i < path.length; i++) {
      const subflowId = path[i];
      const seed = ownEntry(captures, subflowId);
      const isLeafHop = i === path.length - 1;
      if (seed === undefined && !isLeafHop) {
        everyLevelAtItsEntry = false;
        hops.push({ subflowId });
        continue;
      }
      const waiting = queues[i + 1]?.pauses;
      const branchTables = tablesAt(i + 1);
      const branch = branchAt(i + 1);
      hops.push({
        subflowId,
        ...(seed !== undefined && { seed }),
        entry: entryAt(i + 1),
        ...(branch && { branch }),
        ...(waiting && { pendingPauses: waiting }),
        ...(branchTables && { branchTables }),
      });
    }
    // Every level entered at its entry: one execution (the mount) per level
    // runs before the stand-in.
    const steps = everyLevelAtItsEntry ? path.length : undefined;
    return new ResumeEntry(entryAt(0), hops, queues[0]?.pauses, steps, tablesAt(0), branchAt(0), args.lazyCharts);
  }

  /**
   * A seed-only entry: each capture seeds the FIRST entry into its subflow,
   * which then starts at its own root. Pass it explicitly as `resume` to
   * TraverserOptions or HandlerDeps — the same one-shot law, without a
   * stand-in or a path. Prefer `plan` when resuming a checkpoint.
   */
  static fromCaptures<TOut, TScope>(captures: Record<string, Record<string, unknown>>): ResumeEntry<TOut, TScope> {
    return new ResumeEntry<TOut, TScope>(
      undefined,
      Object.entries(captures).map(([subflowId, seed]) => ({ subflowId, seed })),
    );
  }

  /**
   * The re-entry into `subflowId`, taken — or `undefined` when this entry is
   * an ordinary one (the subflow is off the pause path, or its hop was already
   * taken). ONE-SHOT: a hop is returned at most once, so a second entry into
   * the same subflow (a loop passing its mount again) runs the real subflow
   * from its real root with its inputMapper.
   */
  enterSubflow(subflowId: string): ResumeHop<TOut, TScope> | undefined {
    const hop = this.pending.get(subflowId);
    if (hop !== undefined) this.pending.delete(subflowId);
    return hop;
  }

  /**
   * The chart of the lazy mount `subflowId`, taken — or `undefined`, and the mount asks its loader. ONE-SHOT, like a
   * hop: a later entry that a run would load for is loaded for.
   */
  takeLazyChart(subflowId: string): BranchChart | undefined {
    const chart = this.lazyCharts.get(subflowId);
    this.lazyCharts.delete(subflowId);
    return chart;
  }

  /** `true` once every hop has been taken — the rest of the run is ordinary. */
  get spent(): boolean {
    return this.pending.size === 0;
  }
}

// ── Raising a waiting sibling's pause ────────────────────────────────────────

/**
 * Queue `queue` behind a pause passing through its level: a pause raised
 * while siblings still wait must carry them to its checkpoint. Each path is
 * cut to that level — the bubble-up prepends the levels above.
 */
export function queueBehind(signal: PauseSignal, queue: readonly QueuedPause[]): void {
  for (const { pause, level } of queue) {
    signal.addPendingPause({
      ...pause,
      subflowPath: pause.subflowPath.slice(level),
      ...(pause.settledFanOuts && { settledFanOuts: pause.settledFanOuts.map((fanOut) => below(fanOut, level)) }),
    });
  }
}

function below(fanOut: SettledFanOut, level: number): SettledFanOut {
  return { ...fanOut, subflowPath: fanOut.subflowPath.slice(level) };
}

/**
 * The first waiting sibling's pause, raised again at its fan-out's level —
 * exactly as it bubbled up to that level the first time (its stage, its
 * question, its own subflow captures), nothing re-run; the rest of the queue
 * waits behind it. The subflows ABOVE the fan-out capture themselves afresh
 * as it bubbles up, so they carry what the resumed child wrote.
 */
export function raiseQueuedPause(queue: readonly QueuedPause[]): PauseSignal {
  const [first, ...rest] = queue;
  const { pause, level } = first;
  const signal = new PauseSignal(pause.pauseData, pause.pausedStageId, pause.pausedBy);
  // The sibling paused in an EARLIER run: its own execution, not this run's.
  if (isPausedExecution(pause.pausedExecution)) {
    signal.stampExecution(pause.pausedExecution.runtimeStageId, pause.pausedExecution.runId);
  }
  // …and the key it ran under (P3), so its own resume re-runs under the same key.
  signal.stampIdempotencyKey(pause.idempotencyKey);
  const path = pause.subflowPath.slice(level);
  for (let i = path.length - 1; i >= 0; i--) {
    const state = ownEntry(pause.subflowStates, path[i]);
    if (state !== undefined) signal.captureSubflowScope(path[i], state);
    signal.prependSubflow(path[i]);
  }
  for (const fanOut of pause.settledFanOuts ?? []) signal.addSettledFanOut(below(fanOut, level));
  queueBehind(signal, rest);
  return signal;
}

// ── Reading the chart ────────────────────────────────────────────────────────

/**
 * The node that mounts `subflowId`, found by DFS from `start` over `next` and
 * `children` (loop-ref stubs skipped — they share their target's id and carry
 * nothing). Cycle-safe (visited by identity, so an absent id terminates too);
 * first match in DFS pre-order (children before `next`, like the builder).
 */
export function findMount<TOut, TScope>(
  start: StageNode<TOut, TScope>,
  subflowId: string,
): StageNode<TOut, TScope> | undefined {
  for (const node of dispatcherIndex(start).keys()) {
    if (node.subflowId === subflowId) return node;
  }
  return undefined;
}

/**
 * The per-item steps on a resume's paths, each with the mounts of its items that still wait. The chart has no such
 * mounts, because a run makes them; and the chart is shared, so they are not put into it.
 */
export type OpenedBatches<TOut = any, TScope = any> = ReadonlyMap<
  StageNode<TOut, TScope>,
  readonly StageNode<TOut, TScope>[]
>;

/**
 * Every real node of one level's graph, in DFS pre-order, mapped to the
 * DISPATCHER whose child-chain holds it — the node whose `children` it
 * descends from (a decider, a selector, a fork) — or `undefined` for a node
 * on the level's own spine. Loop stubs are skipped; visited by identity, so
 * two mounts sharing an id are both indexed and a cycle terminates.
 */
export function dispatcherIndex<TOut, TScope>(
  root: StageNode<TOut, TScope>,
  opened?: OpenedBatches<TOut, TScope>,
): Map<StageNode<TOut, TScope>, StageNode<TOut, TScope> | undefined> {
  const index = new Map<StageNode<TOut, TScope>, StageNode<TOut, TScope> | undefined>();
  const stack: Array<[StageNode<TOut, TScope>, StageNode<TOut, TScope> | undefined]> = [[root, undefined]];
  for (let top = stack.pop(); top !== undefined; top = stack.pop()) {
    const [node, dispatcher] = top;
    if (node.isLoopRef || index.has(node)) continue;
    index.set(node, dispatcher);
    // LIFO: push `next` first and children reversed, so children are visited
    // before `next` and the first child first — pre-order, like the builder.
    if (node.next) stack.push([node.next, dispatcher]);
    const children = opened?.get(node) ?? node.children;
    if (children) {
      for (let i = children.length - 1; i >= 0; i--) stack.push([children[i], node]);
    }
  }
  return index;
}

/** One graph, read once. */
interface GraphIndex<TOut, TScope> {
  /** {@link dispatcherIndex}. */
  readonly dispatchers: Map<StageNode<TOut, TScope>, StageNode<TOut, TScope> | undefined>;
  /** The mounts, by subflow id: a per-item step can have a thousand. */
  readonly mounts: Map<string, StageNode<TOut, TScope>[]>;
}

/** One plan's view of the chart: each level's index built once. */
class ChartIndex<TOut, TScope> {
  private readonly indexes = new Map<StageNode<TOut, TScope>, GraphIndex<TOut, TScope>>();

  constructor(private readonly opened?: OpenedBatches<TOut, TScope>) {}

  private of(root: StageNode<TOut, TScope>): GraphIndex<TOut, TScope> {
    let index = this.indexes.get(root);
    if (!index) {
      index = { dispatchers: dispatcherIndex(root, this.opened), mounts: new Map() };
      for (const node of index.dispatchers.keys()) {
        if (!node.subflowId) continue;
        const same = index.mounts.get(node.subflowId);
        if (same) same.push(node);
        else index.mounts.set(node.subflowId, [node]);
      }
      this.indexes.set(root, index);
    }
    return index;
  }

  /** Every mount of `subflowId` in `root`'s graph, in DFS pre-order. */
  mountsOf(root: StageNode<TOut, TScope>, subflowId: string): readonly StageNode<TOut, TScope>[] {
    return this.of(root).mounts.get(subflowId) ?? [];
  }

  /** The one mount of `subflowId` in `root`'s graph — refused when absent or ambiguous. */
  onlyMount(root: StageNode<TOut, TScope>, subflowId: string, graphName: string): StageNode<TOut, TScope> {
    const found = this.mountsOf(root, subflowId);
    if (found.length === 0) {
      throw new Error(
        `Cannot resume: the mount of subflow '${subflowId}' is not reachable from ${graphName}. ` +
          "The checkpoint's subflowPath does not match this chart — it may have changed since the checkpoint was created.",
      );
    }
    if (found.length > 1) {
      throw new Error(
        `Cannot resume: subflow '${subflowId}' is mounted more than once in ${graphName} ` +
          `(${found.map((node) => `'${node.name}'`).join(', ')}), and a checkpoint's subflowPath cannot say which ` +
          'mount paused. Give each mount its own subflow id to make a pause inside it resumable.',
      );
    }
    return found[0];
  }

  /** The real stage `id` in `root`'s graph (first in DFS pre-order), if any. */
  stage(root: StageNode<TOut, TScope>, id: string): StageNode<TOut, TScope> | undefined {
    for (const node of this.of(root).dispatchers.keys()) if (node.id === id) return node;
    return undefined;
  }

  /** The branches of `dispatcher`: those of the chart, or the items that wait in a per-item step. */
  private branchesOf(dispatcher: StageNode<TOut, TScope>): readonly StageNode<TOut, TScope>[] {
    return this.opened?.get(dispatcher) ?? dispatcher.children ?? [];
  }

  /** The dispatcher whose child-chain holds `node` in `root`'s graph (`undefined` on the spine). */
  dispatcherOf(root: StageNode<TOut, TScope>, node: StageNode<TOut, TScope>): StageNode<TOut, TScope> | undefined {
    return this.of(root).dispatchers.get(node);
  }

  /**
   * The one-shot entry for `child` (a mount on the path, or the paused stage)
   * in `root`'s graph: `replacement` (the node that runs — the mount itself,
   * or the stand-in) with what still runs in the same place attached where its
   * chain ends:
   *
   *   • on the level's spine: nothing to attach — the spine goes on by itself;
   *   • a DECIDER's branch: the decider's `next`, and past a decider with no
   *     `next` that of the one enclosing it, up to the first fan-out;
   *   • a FORK's or SELECTOR's branch: nothing — what follows the fan-out runs
   *     in another place ({@link branch}).
   *
   * Nothing to attach: `replacement` itself.
   */
  entry(
    root: StageNode<TOut, TScope>,
    child: StageNode<TOut, TScope>,
    replacement: StageNode<TOut, TScope>,
  ): StageNode<TOut, TScope> {
    return appendAtChainEnd(replacement, this.after(root, child)?.next);
  }

  /** The branch that holds `child`, and the fan-outs around it. `undefined`: no fan-out is. */
  branch(root: StageNode<TOut, TScope>, child: StageNode<TOut, TScope>): ResumedBranch<TOut, TScope> | undefined {
    const fanOuts: ResumedFanOut<TOut, TScope>[] = [];
    const dispatcher = this.dispatcherOf(root, child);
    let path = '';
    let inner = child;
    for (let at = dispatcher; at !== undefined; at = this.dispatcherOf(root, at)) {
      if (!at.deciderFn) {
        const { id, name } = branchHolding(this.branchesOf(at), inner)!;
        const join = this.follow(root, at);
        const batch = at.parallelForEach && { node: at, ...(join && { next: join.next }) };
        const failFast = (at.parallelForEach?.failFast ?? at.failFast) === true;
        fanOuts.push({ id: at.id, branch: { id, name }, failFast, ...(batch ? { batch } : join && { join }) });
        path = id; // the outermost fan-out has the last word
      }
      inner = at;
    }
    if (fanOuts.length === 0) return undefined;
    const isFirstStep = !dispatcher!.deciderFn && this.branchesOf(dispatcher!).includes(child);
    return { path, ...(isFirstStep && { mergesInto: fanOuts.length === 1 ? '' : path }), fanOuts };
  }

  /**
   * The fan-outs around `node` whose TABLE OF BRANCHES the level's walk must still build, innermost first.
   *
   * Outward from `node`: a fork or selector with nothing after it gives its table; a dispatcher with a `next` gives
   * what that chain gives, so every table inside it is not a value any more; a decider without one gives its
   * branch's own value. `undefined` when none is left, or when the checkpoint does not say what the finished
   * branches gave (an older release wrote it): the walk's own value then stands, as before.
   *
   * A per-item step is always open: it writes its results, whatever runs after it. `waiting`: the branches at this
   * level that wait to be asked.
   */
  openTables(
    root: StageNode<TOut, TScope>,
    node: StageNode<TOut, TScope>,
    path: readonly string[],
    settled: readonly SettledFanOut[],
    waiting: readonly string[] = [],
  ): OpenBranchTable[] | undefined {
    let open: Array<{ fanOut: StageNode<TOut, TScope>; branchId: string }> = [];
    let inner = node;
    for (let at = this.dispatcherOf(root, node); at !== undefined; at = this.dispatcherOf(root, at)) {
      if (at.next) open = open.filter(({ fanOut }) => fanOut.parallelForEach);
      if (at.parallelForEach || (!at.next && !at.deciderFn)) {
        open.push({ fanOut: at, branchId: branchHolding(this.branchesOf(at), inner)!.id });
      }
      inner = at;
    }
    if (open.length === 0) return undefined;
    const hasBatch = open.some(({ fanOut }) => fanOut.parallelForEach);
    const tables: OpenBranchTable[] = [];
    for (const { fanOut, branchId } of open) {
      const record = settled.find((s) => isSameFanOut(s, { fanOutId: fanOut.id, subflowPath: path }));
      if (fanOut.parallelForEach) {
        tables.push(openBatch(fanOut, branchId, waiting, record));
      } else if (record) {
        const branchIds = fanOut.children!.map((child) => child.id);
        tables.push({ fanOutId: fanOut.id, branchId, branchIds, settled: record.branches });
      } else if (hasBatch) {
        // No release wrote the one without the other.
        throw new Error(
          `Cannot resume: the checkpoint does not say what the finished branches of '${fanOut.id}' gave.`,
        );
      } else {
        return undefined;
      }
    }
    return tables;
  }

  /** What runs in the same place once `node`'s chain ends: the `next` of the deciders around it, up to a fan-out. */
  private after(root: StageNode<TOut, TScope>, node: StageNode<TOut, TScope>): ResumedJoin<TOut, TScope> | undefined {
    const dispatcher = this.dispatcherOf(root, node);
    return dispatcher?.deciderFn ? this.follow(root, dispatcher) : undefined;
  }

  /** What follows `dispatcher`: its own `next` chain, then — where that ends — what runs {@link after} it. */
  private follow(
    root: StageNode<TOut, TScope>,
    dispatcher: StageNode<TOut, TScope>,
  ): ResumedJoin<TOut, TScope> | undefined {
    const outer = this.after(root, dispatcher);
    if (!dispatcher.next) return outer;
    return { from: dispatcher, next: appendAtChainEnd(dispatcher.next, outer?.next) };
  }
}

/** The one of `branches` whose own chain holds `node`. */
function branchHolding<TOut, TScope>(
  branches: readonly StageNode<TOut, TScope>[],
  node: StageNode<TOut, TScope>,
): StageNode<TOut, TScope> | undefined {
  return branches.find((child) => {
    const seen = new Set<StageNode<TOut, TScope>>();
    for (let at: StageNode<TOut, TScope> | undefined = child; at && !at.isLoopRef && !seen.has(at); at = at.next) {
      if (at === node) return true;
      seen.add(at);
    }
    return false;
  });
}

/**
 * `start`'s chain with `after` attached where it ends — the chain's nodes
 * copied on the way (never registered anywhere: ids still resolve to the real
 * nodes). A chain that ends in a loop stub (or loops back on itself) is
 * returned as is: control leaves it through the loop, never "after" it.
 */
function appendAtChainEnd<TOut, TScope>(
  start: StageNode<TOut, TScope>,
  after: StageNode<TOut, TScope> | undefined,
): StageNode<TOut, TScope> {
  if (after === undefined) return start;
  const chain: StageNode<TOut, TScope>[] = [];
  const seen = new Set<StageNode<TOut, TScope>>();
  for (let node: StageNode<TOut, TScope> | undefined = start; node !== undefined; node = node.next) {
    if (node.isLoopRef || seen.has(node)) return start;
    seen.add(node);
    chain.push(node);
  }
  let next = after;
  for (let i = chain.length - 1; i >= 0; i--) {
    const node = copyStageNode(chain[i]);
    node.next = next;
    next = node;
  }
  return next;
}

// ── Waiting siblings ─────────────────────────────────────────────────────────

/** The sibling pauses waiting at one level, and the fan-out they wait in. */
interface LevelQueue<TOut, TScope> {
  readonly fanOut: StageNode<TOut, TScope>;
  readonly pauses: QueuedPause[];
}

/**
 * Place `checkpoint.pendingPauses` (decoded — `pause/record.ts`) and queue each at the
 * level of its fan-out: the depth where its path parts from the paused
 * stage's. There, the paused stage's child (a mount on the path, or the stage
 * itself) and the sibling's must both hang off ONE parallel dispatcher — a
 * fork or a selector — or the record is not a sibling and the resume is
 * refused rather than asked a question the chart could not have raised.
 */
function queueSiblingPauses<TOut, TScope>(
  pending: readonly PendingPause[] | undefined,
  at: {
    chart: ChartIndex<TOut, TScope>;
    subflows: Record<string, { root: StageNode<TOut, TScope> }> | undefined;
    root: StageNode<TOut, TScope>;
    path: readonly string[];
    graphs: readonly StageNode<TOut, TScope>[];
    mounts: readonly StageNode<TOut, TScope>[];
    paused: StageNode<TOut, TScope> | undefined;
  },
): Array<LevelQueue<TOut, TScope> | undefined> {
  const queues: Array<LevelQueue<TOut, TScope> | undefined> = [];
  if (pending === undefined) return queues;
  // The codec's check (`pause/record.ts`) — `plan` is a public door too, so it
  // never takes a sibling record unchecked, however it was handed one.
  const decoded = decodePendingPauses(pending);
  const { chart, subflows, root, path, graphs, mounts, paused } = at;
  const seen = new Set<string>();

  // Each record's FIELDS are checked above; here it is asked whether the
  // record fits THIS chart.
  decoded.forEach((pause, n) => {
    // One record per paused sibling: a repeat would ask the same question twice.
    const key = JSON.stringify([pause.subflowPath, pause.pausedStageId]);
    if (seen.has(key)) {
      throw new Error(
        `Cannot resume: checkpoint.pendingPauses[${n}] ('${pause.pausedStageId}') repeats an earlier entry.`,
      );
    }
    seen.add(key);
    let level = 0;
    while (level < path.length && level < pause.subflowPath.length && path[level] === pause.subflowPath[level]) level++;
    const graph = graphs[level];
    const ours = level < path.length ? mounts[level] : paused;
    const theirMounts = level < pause.subflowPath.length ? chart.mountsOf(graph, pause.subflowPath[level]) : [];
    const theirs =
      level < pause.subflowPath.length
        ? theirMounts.length === 1
          ? theirMounts[0]
          : undefined
        : chart.stage(graph, pause.pausedStageId);
    const fanOut = ours ? chart.dispatcherOf(graph, ours) : undefined;
    const isSibling =
      ours !== undefined &&
      theirs !== undefined &&
      ours !== theirs &&
      fanOut !== undefined &&
      chart.dispatcherOf(graph, theirs) === fanOut &&
      !fanOut.deciderFn &&
      (queues[level] === undefined || queues[level]!.fanOut === fanOut);
    if (!isSibling || !walksToItsStage(chart, subflows, graph, pause, level)) {
      throw new Error(
        `Cannot resume: checkpoint.pendingPauses[${n}] ('${pause.pausedStageId}') is not a parallel sibling of ` +
          `the paused stage '${paused?.id ?? '?'}' in this chart — no fork or selector runs them both, or its ` +
          'path does not lead to that stage. The chart may have changed since the checkpoint was created.',
      );
    }
    const leafRoot =
      pause.subflowPath.length === 0 ? root : ownEntry(subflows, pause.subflowPath[pause.subflowPath.length - 1])?.root;
    const stageName = (leafRoot && chart.stage(leafRoot, pause.pausedStageId)?.name) ?? pause.pausedStageId;
    const queue = (queues[level] ??= { fanOut: fanOut!, pauses: [] });
    queue.pauses.push({ pause, level, stageName });
  });
  return queues;
}

/**
 * Whether a waiting sibling's WHOLE path below its fan-out walks this chart:
 * every segment the only mount of its subflow in the enclosing graph, every
 * subflow registered, and the paused stage in the last graph — checked at
 * the FIRST resume, so a tampered record is refused up front, not when its
 * turn comes.
 */
function walksToItsStage<TOut, TScope>(
  chart: ChartIndex<TOut, TScope>,
  subflows: Record<string, { root: StageNode<TOut, TScope> }> | undefined,
  fanOutGraph: StageNode<TOut, TScope>,
  pause: PendingPause,
  level: number,
): boolean {
  let graph = fanOutGraph;
  for (let i = level; i < pause.subflowPath.length; i++) {
    if (chart.mountsOf(graph, pause.subflowPath[i]).length !== 1) return false;
    const definition = ownEntry(subflows, pause.subflowPath[i]);
    if (!definition) return false;
    graph = definition.root;
  }
  return chart.stage(graph, pause.pausedStageId) !== undefined;
}

/** `record[key]` only when it is the record's OWN property — never through the prototype chain. */
function ownEntry<T>(record: Record<string, T> | undefined, key: string): T | undefined {
  return record && Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}
