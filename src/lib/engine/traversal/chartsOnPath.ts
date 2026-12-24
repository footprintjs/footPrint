/**
 * chartsOnPath — the charts a resume needs and the built chart does not hold: made again, before the resume is planned.
 *
 * Two kinds of chart are made while a run goes on. A LAZY chart is loaded when a run reaches its mount. The chart of an
 * ITEM is made by the `branch` of a per-item step (`addParallelForEach`). A question asked inside one of them names a
 * stage that a resume cannot find. This walks the paths of a checkpoint, from the outside in, and makes each missing
 * chart: a lazy one with the loader the run used, one of an item from the item the pause saved
 * (`handlers/batchItem.ts`).
 *
 * WHY before the plan, not when the resumed run reaches the mount: until the plan stands nothing is touched. A load
 * that fails, hangs past the deadline or gives another chart then refuses the resume, and the question stays open. In
 * the run it would be a failed branch, which a fan-out may keep, and the answer would be gone.
 *
 * WHY the shared chart is not written to: concurrent runs read it. The tables here belong to this resume, and the
 * traverser puts each chart in its own tables when it reaches the mount, as on a run. The mount of an item is not in
 * the chart at all, so the plan is handed the mounts beside it (`ResumeEntry · OpenedBatches`).
 */
import { parseBranchSegment } from '../../ids/branchSegment.js';
import type { SettledFanOut } from '../../pause/types.js';
import { prefixNodeTree } from '../graph/prefixNodeTree.js';
import type { StageNode } from '../graph/StageNode.js';
import { WaitingItems } from '../handlers/batchItem.js';
import { lazyChart } from '../handlers/lazyChart.js';
import { type OpenedBatches, dispatcherIndex } from '../handlers/ResumeEntry.js';
import { refuseStopped } from '../handlers/stopSignal.js';
import type { BranchChart, StageFunction } from '../types.js';
import { RunTable } from './runTable.js';
import { installPrefixedChart } from './subflowBindings.js';

type Definition<TOut, TScope> = { root: StageNode<TOut, TScope> };
/** A list of subflow ids, outermost first. */
type Path = readonly string[];

/** What a resume is planned against: the chart as built, and the charts that were made for the paused stages. */
export interface ResumableChart<TOut = any, TScope = any> {
  readonly root: StageNode<TOut, TScope>;
  readonly stageMap: ReadonlyMap<string, StageFunction<TOut, TScope>>;
  readonly subflows?: Record<string, Definition<TOut, TScope>>;
  /** Each lazy chart that was loaded for the plan, by its mount's subflow id. */
  readonly lazyCharts?: ReadonlyMap<string, BranchChart>;
  /** The per-item steps on the paths, each with the mounts of its items that wait. */
  readonly openedBatches?: OpenedBatches<TOut, TScope>;
}

/** Does one of `paths` go through a chart that the built one does not hold? */
export function needsCharts(chart: ResumableChart, paths: readonly Path[]): boolean {
  if (!paths.some((path) => path.length > 0)) return false; // the common resume: a question at the top level
  const subflows = RunTable.fromRecord(chart.subflows);
  const levels = new Levels();
  return paths.some((path) => {
    let graph: StageNode | undefined = chart.root;
    for (const id of path) {
      if (!graph) return false;
      if (levels.mount(graph, id)?.subflowResolver || levels.itemStep(graph, id)) return true;
      graph = subflows.get(id)?.root;
    }
    return false;
  });
}

/**
 * `chart` with every chart on `paths` made. `saved`: what the checkpoint and its waiting pauses hold of their fan-outs.
 * Rejects as the loader or `branch` does, with `stop`'s reason, or when the checkpoint does not hold an item.
 *
 * One pass over each path, one index for each graph: a batch can have a thousand items that wait.
 */
export async function withChartsOnPaths<TOut, TScope>(
  chart: ResumableChart<TOut, TScope>,
  paths: readonly Path[],
  saved: readonly SettledFanOut[],
  stop: AbortSignal | undefined,
): Promise<ResumableChart<TOut, TScope>> {
  const stageMap = RunTable.from(chart.stageMap);
  const subflows = RunTable.fromRecord(chart.subflows);
  const levels = new Levels<TOut, TScope>();
  const items = new WaitingItems(saved);
  const lazyCharts = new Map<string, BranchChart>();
  const openedBatches = new Map<StageNode<TOut, TScope>, StageNode<TOut, TScope>[]>();
  const made = new Set<string>();

  const install = (id: string, { root, ...tables }: BranchChart): void => {
    made.add(id);
    installPrefixedChart(stageMap, subflows, tables, id, prefixNodeTree(root as StageNode<TOut, TScope>, id));
  };

  for (const path of paths) {
    let graph: StageNode<TOut, TScope> | undefined = chart.root;
    for (const [depth, id] of path.entries()) {
      if (!graph) break; // a path the chart cannot walk is left for the plan to refuse
      const mount = levels.mount(graph, id);
      const step = levels.itemStep(graph, id);
      if (step && !made.has(id)) {
        const opened = items.open(step.node, path.slice(0, depth), step.index);
        install(id, opened.chart);
        const mounts = openedBatches.get(step.node);
        if (mounts) mounts.push(opened.mount);
        else openedBatches.set(step.node, [opened.mount]);
      } else if (mount?.subflowResolver && !made.has(id)) {
        refuseStopped(stop);
        const loaded = await lazyChart(mount, stop);
        install(id, loaded);
        lazyCharts.set(id, loaded);
      }
      graph = subflows.get(id)?.root;
    }
  }
  return { root: chart.root, stageMap, subflows: subflows.asRecord(), lazyCharts, openedBatches };
}

/** What a path can go through in a graph. */
interface Level<TOut, TScope> {
  readonly mounts: Map<string, StageNode<TOut, TScope>>;
  readonly itemSteps: Map<string, StageNode<TOut, TScope>>;
}

/** The graphs that the paths go through, each read once. */
class Levels<TOut = any, TScope = any> {
  private readonly known = new Map<StageNode<TOut, TScope>, Level<TOut, TScope>>();

  /** The mount of the subflow `id`, the first one in the order of the chart. */
  mount(graph: StageNode<TOut, TScope>, id: string): StageNode<TOut, TScope> | undefined {
    return this.of(graph).mounts.get(id);
  }

  /** The per-item step that `segment` names an item of, and the place of that item. */
  itemStep(
    graph: StageNode<TOut, TScope>,
    segment: string,
  ): { node: StageNode<TOut, TScope>; index: number } | undefined {
    const parsed = parseBranchSegment(segment);
    const node = parsed && this.of(graph).itemSteps.get(parsed.parentStageId);
    return node && { node, index: parsed.index };
  }

  private of(graph: StageNode<TOut, TScope>): Level<TOut, TScope> {
    let level = this.known.get(graph);
    if (!level) {
      level = { mounts: new Map(), itemSteps: new Map() };
      for (const node of dispatcherIndex(graph).keys()) {
        if (node.subflowId && !level.mounts.has(node.subflowId)) level.mounts.set(node.subflowId, node);
        if (node.parallelForEach && !level.itemSteps.has(node.id)) level.itemSteps.set(node.id, node);
      }
      this.known.set(graph, level);
    }
    return level;
  }
}
