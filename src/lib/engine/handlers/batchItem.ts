/**
 * batchItem — one item of a per-item step (`addParallelForEach`): its chart, its mount, and what a pause saves of a
 * step whose items have not all ended.
 *
 * The charts of the items are made while the run goes on, so they are not in the chart that a resume reads. The step
 * may not be able to pick the same items a second time either: the list can have changed. So a pause saves the items
 * that still wait, and what the finished ones gave. The resume makes the charts of the waiting items again from that
 * (`traversal/chartsOnPath.ts`), and no finished item runs twice.
 *
 * The run and the resume make a mount with the same function, so an item has the same id and the same name in both.
 */
import { buildBranchSegment } from '../../ids/branchSegment.js';
import type { PausedBatch, SettledFanOut } from '../../pause/types.js';
import { unwrapHandles } from '../../reactive/handles.js';
import type { StageNode } from '../graph/StageNode.js';
import type { BranchChart, NodeResultType, SubflowMountOptions } from '../types.js';
import { type OpenBranchTable, settledBranches } from './branchTables.js';

/** The chart of the item at `index`, from the step's `branch`. */
export function chartOfItem(node: StageNode, item: unknown, index: number): BranchChart {
  const chart = node.parallelForEach!.branch(item, index);
  if (!chart || !chart.root) {
    throw new Error(
      `parallelForEach '${node.id}': branch(item, ${index}) must return a built chart ` +
        '(the result of flowChart(...).build()).',
    );
  }
  return chart;
}

/** The step that runs the chart of the item at `index`. */
export function mountOfItem<TOut, TScope>(
  node: StageNode<TOut, TScope>,
  index: number,
  subflowMountOptions: SubflowMountOptions,
): StageNode<TOut, TScope> {
  const id = buildBranchSegment(node.id, index);
  const name = `${node.name} [${index}]`;
  return { name, id, isSubflowRoot: true, subflowId: id, subflowName: name, subflowMountOptions };
}

/** The item is visible in the state of its chart, and so in the record, not only to the code that made the chart. */
export function inputOfItem(item: unknown, index: number): SubflowMountOptions {
  return { inputMapper: () => ({ item, index }) };
}

/** What the step stores for an item: what its chart gave, or else the state it ended with. */
export function resultOfItem(result: unknown, state: () => unknown): unknown {
  return result ?? state();
}

/** Can the results of the step hold `value`? If not, the commit of the step fails, whatever the other items give. */
export function isStorable(value: unknown): boolean {
  try {
    structuredClone(unwrapHandles(value));
    return true;
  } catch {
    return false;
  }
}

/**
 * What a pause saves of the step. `finished` holds the items that have ended, by the id of their mount.
 *
 * Nothing when a finished item gave a value that cannot be stored: the step fails on it whatever the answers are, so
 * nobody is asked for nothing.
 */
export function pausedBatch(
  node: StageNode,
  items: readonly unknown[],
  count: number,
  finished: Readonly<Record<string, NodeResultType>>,
  stateOf: (id: string) => unknown,
): SettledFanOut | undefined {
  const ended: Record<string, NodeResultType> = {};
  const waiting: Array<PausedBatch['items'][number]> = [];
  for (let index = 0; index < count; index++) {
    const id = buildBranchSegment(node.id, index);
    const entry = finished[id];
    if (entry === undefined) {
      waiting.push({ index, item: items[index] });
    } else if (entry.isError) {
      // The results hold nothing of a failed item, so neither does the pause.
      ended[id] = { id, result: undefined, isError: true };
    } else {
      const result = resultOfItem(entry.result, () => stateOf(id));
      if (!isStorable(result)) return undefined;
      ended[id] = { id, result, isError: false };
    }
  }
  return { fanOutId: node.id, subflowPath: [], branches: settledBranches(ended), batch: { count, items: waiting } };
}

/** The items that wait in the per-item steps of a checkpoint, found by step and place. */
export class WaitingItems {
  private readonly steps = new Map<string, Map<number, unknown>>();

  /** `saved`: what the checkpoint and its waiting pauses hold of their fan-outs. Of two entries, the first stands. */
  constructor(saved: readonly SettledFanOut[]) {
    for (const { fanOutId, subflowPath, batch } of saved) {
      const key = stepKey(fanOutId, subflowPath);
      if (batch && !this.steps.has(key)) {
        this.steps.set(key, new Map(batch.items.map(({ index, item }) => [index, item])));
      }
    }
  }

  /** The chart of the item at `index`, made again, and the mount that runs it. `path` leads to the graph of `node`. */
  open<TOut, TScope>(
    node: StageNode<TOut, TScope>,
    path: readonly string[],
    index: number,
  ): { chart: BranchChart; mount: StageNode<TOut, TScope> } {
    const items = this.steps.get(stepKey(node.id, path));
    if (!items) throw notSaved(node);
    if (!items.has(index)) {
      throw new Error(`Cannot resume: the checkpoint does not hold item ${index} of '${node.id}', which still waits.`);
    }
    const item = items.get(index);
    const chart = chartOfItem(node, item, index);
    return { chart, mount: { ...mountOfItem(node, index, inputOfItem(item, index)), subflowResolver: () => chart } };
  }
}

const stepKey = (fanOutId: string, path: readonly string[]): string => JSON.stringify([fanOutId, ...path]);

function notSaved(node: StageNode): Error {
  return new Error(
    `Cannot resume: the checkpoint does not hold the items of '${node.id}' and what the finished ones gave. ` +
      'A version before this one saved it. Run the chart again.',
  );
}

/**
 * The table of a per-item step that a resume goes on with, inside the item `branchId`. `waiting`: the items that are
 * asked after it.
 *
 * Refused when an item is in neither half, or waits and is never asked: its place in the results would be empty, and
 * nothing would say why. A checkpoint of 16.0.0 or older holds no half at all.
 */
export function openBatch(
  node: StageNode,
  branchId: string,
  waiting: readonly string[],
  saved: SettledFanOut | undefined,
): OpenBranchTable {
  const { branches = [], batch } = saved ?? {};
  if (!batch) throw notSaved(node);
  // One item can wait with more than one question.
  const asked = new Set([branchId, ...waiting]);
  const known = new Set([...asked, ...branches.map(({ id }) => id)]);
  const branchIds = Array.from({ length: known.size }, (_, index) => buildBranchSegment(node.id, index));
  const eachIsOne = known.size === asked.size + branches.length && known.size === batch.count;
  if (!eachIsOne || !branchIds.every((id) => known.has(id))) {
    throw new Error(
      `Cannot resume: the checkpoint does not say what became of each of the ${batch.count} items of '${node.id}'.`,
    );
  }
  return { fanOutId: node.id, branchId, branchIds, settled: branches, batch };
}
