/**
 * resumedBranch — a resume that goes on inside a branch of a fork or selector.
 *
 * On a run, a fan-out gives each branch a place of its own: its steps write in the branch's namespace
 * (`runs/<branch id>`), and a `$break` there ends that branch, not the run. The step after the fan-out is back in the
 * fan-out's own place.
 *
 * A resume starts AT the paused step, so the fan-out does not run again to set that up. Here the resumed level does it:
 * the branch first, in its own place, and then, fan-out by fan-out outward, what follows each of them. `ResumeEntry`
 * plans it from the chart ({@link ResumedBranch}); {@link walkResumedLevel} walks it.
 *
 * Without this, a resumed branch wrote over its parent's values (the step after the fan-out then read them, and
 * `runs.<branch>` stayed empty), and a `$break` in it ended the whole run before that step.
 */
import type { StageContext } from '../../memory/StageContext.js';
import type { PauseSignal } from '../../pause/types.js';
import { isPauseSignal } from '../../pause/types.js';
import type { StageNode } from '../graph/StageNode.js';
import type { IExecutionRuntime } from '../types.js';
import type { ResumedBranchTables } from './branchTables.js';
import type { QueuedPause } from './ResumeEntry.js';
import { queueBehind } from './ResumeEntry.js';
import type { BreakFlag, ExecuteNodeFn } from './types.js';

/** A step that follows a fan-out: `next`, in the chart after `from` (the fan-out, or a decider around it). */
export interface ResumedJoin<TOut = any, TScope = any> {
  readonly from: StageNode<TOut, TScope>;
  readonly next: StageNode<TOut, TScope>;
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
  /** What follows each fan-out around the entry, innermost first. `undefined`: nothing does. */
  readonly joins: readonly (ResumedJoin<TOut, TScope> | undefined)[];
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

/** What the walk needs of the traverser. */
export interface LevelWalker<TOut = any, TScope = any> {
  readonly run: ExecuteNodeFn<TOut, TScope>;
  /** Move from the last step that ran to the one after a fan-out: a loop edge is resolved to its target. */
  moveOn(
    join: ResumedJoin<TOut, TScope>,
    last: StageContext,
    branchPath: string,
  ): { readonly node: StageNode<TOut, TScope>; readonly context: StageContext };
  /** Ask the first waiting sibling's question again. */
  askWaiting(waiting: readonly QueuedPause[], context: StageContext): PauseSignal;
}

/**
 * Walk the level.
 *
 * With parallel siblings' pauses waiting (9.28.0), only the branch runs, and then the first waiting pause is raised
 * again, the rest behind it. Nothing of the sibling re-runs; its question comes back as it was asked. A pause raised
 * from inside the branch (the resumed step asking again) carries every waiting sibling instead, so none is dropped.
 *
 * With `tables`, a fork or selector around the entry has nothing after it, so the level gives the table of its
 * branches, as it does without a pause. Each pause raised here carries what the table already holds.
 */
export async function walkResumedLevel<TOut, TScope>(
  level: ResumedLevel<TOut, TScope>,
  walker: LevelWalker<TOut, TScope>,
): Promise<any> {
  const { entry, context, breakFlag, branch, waiting, tables } = level;
  const joins = branch?.joins ?? [];
  // The steps after the outermost fan-out are the level's own again.
  const placeAfter = (fanOuts: number): [BreakFlag, string] =>
    fanOuts === joins.length ? [breakFlag, ''] : [{ shouldBreak: false }, branch!.path];

  let result: any;
  try {
    result = await walker.run(entry, context, ...placeAfter(0));
    for (const [i, join] of waiting ? [] : joins.entries()) {
      if (!join) continue;
      const place = placeAfter(i + 1);
      const { node, context: at } = walker.moveOn(join, lastFrame(context), place[1]);
      result = await walker.run(node, at, ...place);
    }
  } catch (error: unknown) {
    if (isPauseSignal(error)) {
      if (waiting) queueBehind(error, waiting);
      tables?.carry(error);
    }
    throw error;
  }
  if (!waiting) return tables ? tables.close(result, context) : result;
  const next = walker.askWaiting(waiting, context);
  tables?.carryEnded(next, result);
  throw next;
}

/** The end of the chain of steps that `context` started. */
function lastFrame(context: StageContext): StageContext {
  let last = context;
  while (last.next) last = last.next;
  return last;
}
