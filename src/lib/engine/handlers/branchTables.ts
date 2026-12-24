/**
 * branchTables — the value of a fork or selector that a resume enters in the middle of.
 *
 * A fork or selector with nothing after it gives the TABLE of its branches:
 * `{ [branchId]: { id, result, isError } }`. That is what `run()` returns, and
 * what an `outputMapper` is handed when such a chart is a subflow.
 *
 * A resume starts AT the paused branch, not at the fan-out, and the finished
 * branches never run again. So the table has two halves: what the finished
 * branches gave travels with the pause ({@link settledBranches}, written by
 * `ChildrenExecutor`), and the resumed level adds its own branch and puts the
 * table together ({@link ResumedBranchTables}, planned by `ResumeEntry`).
 *
 * Without this, a resumed run gave the paused branch's own value instead, and
 * an `outputMapper` was handed the child's state where the run without a pause
 * hands it the table.
 */
import { isDevMode } from '../../devMode.js';
import { buildBranchSegment } from '../../ids/branchSegment.js';
import type { StageContext } from '../../memory/StageContext.js';
import type { PausedBatch, PauseSignal, SettledBranch, SettledFanOut } from '../../pause/types.js';
import { unwrapHandles } from '../../reactive/handles.js';
import type { NodeResultType } from '../types.js';
import { retainChildResult } from './stageError.js';

/** Every table the engine built, so that a branch that gave one is told from a branch that returned an object. */
const TABLES = new WeakSet<object>();

/** A fan-out's results are its value: the table of its branches. */
export function asBranchTable(results: Record<string, NodeResultType>): Record<string, NodeResultType> {
  TABLES.add(results);
  return results;
}

/** What a pause carries of a fork or selector whose table is its value: see `ChildrenExecutor · executeNodeChildren`. */
export function savedTable(fanOutId: string): (finished: Readonly<Record<string, NodeResultType>>) => SettledFanOut {
  return (finished) => ({ fanOutId, subflowPath: [], branches: settledBranches(finished) });
}

/**
 * The finished branches of a fan-out as a checkpoint can store them. A value
 * that cannot be copied (a function, a socket) must not fail the pause, so it
 * is left out: that branch then reads `result: undefined` after the resume.
 */
export function settledBranches(results: Readonly<Record<string, NodeResultType>>): SettledBranch[] {
  return Object.values(results).map(settledBranch);
}

function settledBranch({ id, result, isError }: NodeResultType): SettledBranch {
  const failed = isError === true;
  if (failed && isErrorObject(result)) return { id, isError: failed, error: storedError(result) };
  if (result === undefined) return { id, isError: failed };
  if (isBranchTable(result)) return { id, isError: failed, table: settledBranches(result) };
  try {
    return { id, isError: failed, result: structuredClone(unwrapHandles(result)) };
  } catch {
    if (isDevMode()) {
      // eslint-disable-next-line no-console
      console.warn(
        `[footprint] Branch '${id}' returned a value that cannot be copied, and another branch of the same fork or ` +
          'selector paused. After the resume the table of branches holds `undefined` for it. Return plain data.',
      );
    }
    return { id, isError: failed };
  }
}

/**
 * An `Error` as data. Its fields can hold anything (an HTTP client may copy a server's answer onto it), and the
 * checkpoint must hold only what its own decoder accepts, or the paused run is lost.
 */
function storedError(thrown: Error): NonNullable<SettledBranch['error']> {
  const name = fieldOf(thrown, 'name');
  const code = fieldOf(thrown, 'code');
  return {
    message: textOf(fieldOf(thrown, 'message')),
    ...(typeof name === 'string' && { name }),
    ...((typeof code === 'string' || Number.isFinite(code)) && { code: code as string | number }),
  };
}

/** A field of a thrown value: a getter that throws gives nothing. */
function fieldOf(thrown: Error, field: string): unknown {
  try {
    return (thrown as unknown as Record<string, unknown>)[field];
  } catch {
    return undefined;
  }
}

function textOf(value: unknown): string {
  if (value === undefined) return '';
  try {
    return String(value);
  } catch {
    return '';
  }
}

function isBranchTable(value: unknown): value is Record<string, NodeResultType> {
  return value !== null && typeof value === 'object' && TABLES.has(value);
}

/** A Proxy whose traps throw is not an `Error` to describe; it goes the way of any other value. */
function isErrorObject(value: unknown): value is Error {
  try {
    return value instanceof Error;
  } catch {
    return false;
  }
}

function tableEntry(branch: SettledBranch, context: StageContext): NodeResultType {
  const { id, isError, table, error } = branch;
  if (table) {
    const entries = table.map((inner) => [inner.id, tableEntry(inner, context)] as const);
    return { id, result: asBranchTable(Object.fromEntries(entries)), isError };
  }
  return retainChildResult(context, { id, result: error ? thrownError(error) : branch.result, isError });
}

function thrownError({ message, name, code }: NonNullable<SettledBranch['error']>): Error {
  const error = new Error(message);
  // Not enumerable, as on a real `TypeError`.
  if (name !== undefined) Object.defineProperty(error, 'name', { value: name, configurable: true, writable: true });
  return code === undefined ? error : Object.assign(error, { code });
}

/** How a branch ended: with a value, or with what it threw. */
export type EndedBranch = Pick<NodeResultType, 'result'> & { readonly isError: boolean };

/** One fan-out a resumed level goes on inside of, whose table is its value. */
export interface OpenBranchTable {
  readonly fanOutId: string;
  /** The branch the resume is in. */
  readonly branchId: string;
  /** Every branch of the fan-out, in chart order: the order of the table. */
  readonly branchIds: readonly string[];
  /** What the finished branches gave. */
  readonly settled: readonly SettledBranch[];
  /** Set for a per-item step, whose table becomes its list of results. It is open whatever runs after the step. */
  readonly batch?: PausedBatch;
}

/** The tables one resumed level must still build, innermost first. */
export class ResumedBranchTables {
  private readonly closed = new Set<OpenBranchTable>();

  /**
   * @param waitingAt the fan-out where a sibling still waits to be asked, when there is one: always the one the
   *   resumed branch hangs off. Its table and the ones around it stay open until the last sibling is resumed.
   */
  constructor(private readonly open: readonly OpenBranchTable[], private readonly waitingAt?: string) {}

  /** What the fan-out gives now that the branch the resume is in has `ended`; `undefined` when its table is not open. */
  close(fanOutId: string, ended: EndedBranch, context: StageContext): Record<string, NodeResultType> | undefined {
    const table = this.open.find((open) => open.fanOutId === fanOutId);
    if (!table) return undefined;
    this.closed.add(table);
    return tableOf(table, ended, context);
  }

  /** The fan-out failed: it gives no table, and a pause raised later has nothing to carry of it. */
  drop(fanOutId: string): void {
    const table = this.open.find((open) => open.fanOutId === fanOutId);
    if (table) this.closed.add(table);
  }

  /** How many branches the fan-out ran. */
  size(fanOutId: string): number {
    return this.open.find((open) => open.fanOutId === fanOutId)?.branchIds.length ?? 0;
  }

  /** A pause raised before these tables are built: each stays open. A step after a per-item step can ask too. */
  carry(signal: PauseSignal): void {
    for (const table of this.open) if (!this.closed.has(table)) signal.addSettledFanOut(stored(table, table.settled));
  }

  /** The resumed branch has `ended` and a waiting sibling is asked next: its table gains this branch. */
  carryEnded(signal: PauseSignal, ended: EndedBranch): void {
    const [innermost] = this.open;
    // A waiting fan-out with a step after it has no table to gain a branch.
    if (innermost?.fanOutId === this.waitingAt) {
      const { branchId, settled } = innermost;
      const branches = [...settled, settledBranch({ id: branchId, ...ended })];
      signal.addSettledFanOut(stored(innermost, branches));
    }
    this.carry(signal); // the first entry added for a fan-out stands
  }
}

/** Relative to the resumed level: the path grows as the signal bubbles up. */
function stored({ fanOutId, batch }: OpenBranchTable, branches: readonly SettledBranch[]): SettledFanOut {
  if (!batch) return { fanOutId, subflowPath: [], branches };
  // Only the items that still wait are made again, so only those are kept.
  const ended = new Set(branches.map(({ id }) => id));
  const items = batch.items.filter(({ index }) => !ended.has(buildBranchSegment(fanOutId, index)));
  return { fanOutId, subflowPath: [], branches, batch: { count: batch.count, items } };
}

function tableOf(table: OpenBranchTable, ended: EndedBranch, context: StageContext): Record<string, NodeResultType> {
  const entries = new Map(table.settled.map((branch) => [branch.id, branch]));
  const out: Record<string, NodeResultType> = {};
  for (const id of table.branchIds) {
    const branch = entries.get(id);
    if (id === table.branchId) out[id] = retainChildResult(context, { id, ...ended });
    else if (branch) out[id] = tableEntry(branch, context);
  }
  return asBranchTable(out);
}
