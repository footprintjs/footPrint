/**
 * resumedBranch — a resume that goes on inside a branch of a fork or selector.
 *
 * On a run, a fan-out gives each branch a place of its own: its steps write in the branch's namespace
 * (`runs/<branch id>`), and a `$break` there ends that branch, not the run. The step after the fan-out is back in the
 * fan-out's own place.
 *
 * A resume starts AT the paused step, so the fan-out does not run again to set that up. Here the resumed level does it:
 * the branch first, in its own place, and then, fan-out by fan-out outward, what each of them does once that branch has
 * ended. `ResumeEntry` plans it from the chart ({@link ResumedBranch}); {@link walkResumedLevel} walks it.
 *
 * Without this, a resumed branch wrote over its parent's values (the step after the fan-out then read them, and
 * `runs.<branch>` stayed empty), a `$break` in it ended the whole run before that step, and a failure in it failed the
 * run where the fan-out keeps it.
 */
import type { StageContext } from '../../memory/StageContext.js';
import type { PauseSignal } from '../../pause/types.js';
import { isPauseSignal } from '../../pause/types.js';
import type { StageNode } from '../graph/StageNode.js';
import type { IExecutionRuntime } from '../types.js';
import { isStorable, resultOfItem } from './batchItem.js';
import type { EndedBranch, ResumedBranchTables } from './branchTables.js';
import { commitStageWrites } from './commitStage.js';
import type { EndedBranches } from './ParallelForEachHandler.js';
import type { QueuedPause } from './ResumeEntry.js';
import { queueBehind } from './ResumeEntry.js';
import type { BreakFlag, ExecuteNodeFn } from './types.js';

/** A step that follows a fan-out: `next`, in the chart after `from` (the fan-out, or a decider around it). */
export interface ResumedJoin<TOut = any, TScope = any> {
  readonly from: StageNode<TOut, TScope>;
  readonly next: StageNode<TOut, TScope>;
}

/** One fork or selector around a resumed level's entry. */
export interface ResumedFanOut<TOut = any, TScope = any> {
  readonly id: string;
  /** The branch of it that the entry is in. */
  readonly branch: { readonly id: string; readonly name: string };
  /** A failed branch fails the fan-out. Otherwise the failure is that branch's result, and the run goes on. */
  readonly failFast: boolean;
  /** What runs after it. Absent: nothing does, or `batch` says it. */
  readonly join?: ResumedJoin<TOut, TScope>;
  /** Set for a per-item step: the step still has to write its results, and then `next` runs. */
  readonly batch?: { readonly node: StageNode<TOut, TScope>; readonly next?: StageNode<TOut, TScope> };
}

/** Where a resumed level goes on, when that is inside a branch. */
export interface ResumedBranch<TOut = any, TScope = any> {
  /** The namespace of the branch: the id of the OUTERMOST fan-out's child. Fan-outs inside a branch share it. */
  readonly path: string;
  /**
   * Set when the level enters the branch at its first step: the namespace of the fan-out itself (`''`: none). What a
   * mount at that step brings back lands there, as on a run.
   */
  readonly mergesInto?: string;
  /** The fan-outs around the entry, innermost first. */
  readonly fanOuts: readonly ResumedFanOut<TOut, TScope>[];
}

/** The first frame of a resumed level, in the place a run gives that step. */
export function firstFrame(
  runtime: Pick<IExecutionRuntime, 'newRoot'>,
  node: Pick<StageNode, 'name' | 'id'>,
  branch: ResumedBranch | undefined,
  after?: StageContext,
): StageContext {
  const path = branch?.path ?? '';
  const frame = after ? after.createNext(path, node.name, node.id) : runtime.newRoot(node.name, node.id, path);
  if (branch?.mergesInto !== undefined) {
    frame.dispatchedFrom = runtime.newRoot(node.name, node.id, branch.mergesInto);
  }
  return frame;
}

/** One level of a resumed run, as `ResumeEntry` planned it. */
export interface ResumedLevel<TOut = any, TScope = any> {
  readonly entry: StageNode<TOut, TScope>;
  readonly context: StageContext;
  /** The level's own break flag. A branch has one of its own. */
  readonly breakFlag: BreakFlag;
  readonly branch: ResumedBranch<TOut, TScope> | undefined;
  /** Siblings that paused too and still wait to be asked. */
  readonly waiting: readonly QueuedPause[] | undefined;
  /** The fan-outs with nothing after them: their value is the table of their branches. */
  readonly tables: ResumedBranchTables | undefined;
}

interface WalkStart<TOut, TScope> {
  readonly node: StageNode<TOut, TScope>;
  readonly context: StageContext;
}

/** What the walk needs of the traverser. */
export interface LevelWalker<TOut = any, TScope = any> {
  readonly run: ExecuteNodeFn<TOut, TScope>;
  /** Move from the last step that ran to the one after a fan-out: a loop edge is resolved to its target. */
  moveOn(join: ResumedJoin<TOut, TScope>, last: StageContext, branchPath: string): WalkStart<TOut, TScope>;
  /** End a per-item step whose items have all ended, or whose failed item fails it. */
  land(
    batch: NonNullable<ResumedFanOut<TOut, TScope>['batch']>,
    ended: EndedBranches,
    last: StageContext,
    branchPath: string,
  ): WalkStart<TOut, TScope>;
  /** The state that the item `id` ended with: its result, when its chart gave none. */
  stateOf(id: string): unknown;
  /** Ask the first waiting sibling's question again. */
  askWaiting(waiting: readonly QueuedPause[], context: StageContext): PauseSignal;
  /** A branch failed: tell whoever a fan-out tells. */
  branchFailed(branch: ResumedFanOut['branch'], context: StageContext, error: unknown): void;
  /** A failure that no branch may keep: the run was cancelled, is out of time, or a step refused its answer. */
  endsTheRun(error: unknown): boolean;
}

/**
 * Walk the level: the branch, and then outward, fan-out by fan-out, what a run does once that branch has ended.
 *
 *   - It FAILED: a `failFast` fan-out fails as well, and the questions that siblings still wait with are not asked. Any
 *     other keeps the failure as the branch's result and goes on. Unless the branch's first step wrote a value that
 *     cannot be stored: a fan-out commits that step once more when the branch ends, and fails with that commit.
 *   - SIBLINGS WAIT (9.28.0): the first waiting pause is raised again, the rest behind it. Nothing of the sibling
 *     re-runs; its question comes back as it was asked. A pause raised from inside the branch (the resumed step asking
 *     again) carries every waiting sibling instead, so none is dropped.
 *   - A PER-ITEM STEP then ends as on a run: it writes its results, or fails with the item that failed, and keeps
 *     that error if it says so (`catchError`).
 *   - Otherwise the step after the fan-out runs, or, with none, the fan-out gives the table of its branches.
 *
 * A step of this level that fails in a STOPPED run (cancelled, out of time, or an answer was refused) is not a failed
 * branch: the level fails, whatever the fan-outs say, and no sibling is asked. Kept as a result, a resume that was
 * cancelled before the answer reached its step would use the answer up. A run keeps a question asked before it was
 * cancelled, because the question would be gone with it. Here the caller still has the checkpoint, with this question
 * and the siblings' in it. (A fork further on in the branch keeps a step that a cancel cut, as on a run: nothing failed
 * here then.)
 */
export async function walkResumedLevel<TOut, TScope>(
  level: ResumedLevel<TOut, TScope>,
  walker: LevelWalker<TOut, TScope>,
): Promise<any> {
  const { entry, context, breakFlag, branch, tables } = level;
  const fanOuts = branch?.fanOuts ?? [];
  let { waiting } = level;

  /** One stretch of the walk: the branch itself (0), or the step after the fan-out before it. */
  const walk = async (stretch: number, from: (branchPath: string) => WalkStart<TOut, TScope>): Promise<EndedBranch> => {
    // The steps after the outermost fan-out are the level's own again.
    const isLast = stretch === fanOuts.length;
    const branchPath = isLast ? '' : branch!.path;
    try {
      const { node, context: at } = from(branchPath);
      const result = await walker.run(node, at, isLast ? breakFlag : { shouldBreak: false }, branchPath);
      return { result, isError: false };
    } catch (error: unknown) {
      if (isPauseSignal(error)) {
        if (waiting) queueBehind(error, waiting);
        tables?.carry(error);
        throw error;
      }
      if (walker.endsTheRun(error)) throw error;
      return { result: error, isError: true };
    }
  };

  let ended = await walk(0, () => ({ node: entry, context }));
  if (ended.isError && fanOuts.length === 0) throw ended.result;
  const notStored = ended.isError && branch?.mergesInto !== undefined ? commitAgain(context) : undefined;
  if (notStored) ended = notStored;
  for (const [i, { id, branch: inside, failFast, join, batch }] of fanOuts.entries()) {
    if (batch && !ended.isError) {
      ended = { result: resultOfItem(ended.result, () => walker.stateOf(inside.id)), isError: false };
      // The step fails on this result whatever the others answer, so they are not asked.
      if (waiting && !isStorable(ended.result)) waiting = undefined;
    }
    if (ended.isError) {
      // The fan-out failed with a commit of its own. No branch did, so there is nobody to tell.
      const itself = i === 0 && notStored !== undefined;
      if (!itself) walker.branchFailed(inside, context, ended.result);
      // A checkpoint of an older release does not say what the other branches gave. Where the table is the level's
      // value there is then nothing to give, and the failure must not be lost with it.
      const hasNoValue = !tables && fanOuts.slice(i).every((outer) => !outer.join);
      if (itself || failFast || hasNoValue) {
        waiting = undefined;
        tables?.drop(id);
        const failed = { failed: true, failure: ended.result } as const;
        if (batch) {
          ended = await walk(i + 1, (branchPath) => walker.land(batch, failed, lastFrame(context), branchPath));
        }
        continue;
      }
    }
    const table = waiting || join ? undefined : tables?.close(id, ended, context);
    const last = lastFrame(context);
    // The run goes on without it, so it is not what the run fails with, should it fail later.
    if (ended.isError) last.failureState.release(ended.result);
    if (waiting) break;
    if (batch) {
      const results = { failed: false, count: tables!.size(id), results: table! } as const;
      ended = await walk(i + 1, (branchPath) => walker.land(batch, results, last, branchPath));
    } else if (join) ended = await walk(i + 1, (branchPath) => walker.moveOn(join, last, branchPath));
    else ended = { result: table ?? ended.result, isError: false };
  }
  if (waiting) {
    const next = walker.askWaiting(waiting, context);
    tables?.carryEnded(next, ended);
    throw next;
  }
  if (ended.isError) throw ended.result;
  return ended.result;
}

/** The fan-out's own commit of its branch's first step. The failure, if it fails. */
function commitAgain(context: StageContext): EndedBranch | undefined {
  try {
    commitStageWrites(context, 'repeat');
    return undefined;
  } catch (error: unknown) {
    return { result: error, isError: true };
  }
}

/** The end of the chain of steps that `context` started. */
function lastFrame(context: StageContext): StageContext {
  let last = context;
  while (last.next) last = last.next;
  return last;
}
