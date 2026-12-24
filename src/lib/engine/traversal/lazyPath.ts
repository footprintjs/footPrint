/**
 * lazyPath — a resume's lazy charts: loaded again, before the resume is planned.
 *
 * A chart that is loaded only when a run reaches it is not part of the built chart. So a question asked inside one
 * names a stage that a resume cannot find. This walks the paths of a checkpoint and asks for each missing chart, from
 * the outside in, with the loader the run used.
 *
 * WHY before the plan, not when the resumed run reaches the mount: until the plan stands nothing is touched. A load
 * that fails, hangs past the deadline or gives another chart then refuses the resume, and the question stays open. In
 * the run it would be a failed branch, which a fan-out may keep, and the answer would be gone.
 *
 * WHY the shared chart is not written to: concurrent runs read it. The tables here belong to this resume, and the
 * traverser puts each chart in its own tables when it reaches the mount (`ResumeEntry · takeLazyChart`), as on a run.
 */
import { prefixNodeTree } from '../graph/prefixNodeTree.js';
import type { StageNode } from '../graph/StageNode.js';
import { lazyChart } from '../handlers/lazyChart.js';
import { findMount } from '../handlers/ResumeEntry.js';
import { refuseStopped } from '../handlers/stopSignal.js';
import type { BranchChart, StageFunction } from '../types.js';
import { RunTable } from './runTable.js';
import { installPrefixedChart } from './subflowBindings.js';

type Definition<TOut, TScope> = { root: StageNode<TOut, TScope> };

/** What a resume is planned against: the chart as built, and the lazy charts the paused stages are in. */
export interface ResumableChart<TOut = any, TScope = any> {
  readonly root: StageNode<TOut, TScope>;
  readonly stageMap: ReadonlyMap<string, StageFunction<TOut, TScope>>;
  readonly subflows?: Record<string, Definition<TOut, TScope>>;
  /** Each lazy chart that was loaded for the plan, by its mount's subflow id. Absent when there is none. */
  readonly lazyCharts?: ReadonlyMap<string, BranchChart>;
}

/** Does one of `paths` (each a list of subflow ids, outermost first) go through a mount whose chart must be loaded? */
export function needsLazyChart(chart: ResumableChart, paths: readonly (readonly string[])[]): boolean {
  if (!paths.some((path) => path.length > 0)) return false; // the common resume: a question at the top level
  return nextToLoad(chart.root, RunTable.fromRecord(chart.subflows), paths, new Map()) !== undefined;
}

/** `chart` with every lazy chart on `paths` loaded. Rejects as the loader does, or with `stop`'s reason. */
export async function withLazyCharts<TOut, TScope>(
  chart: ResumableChart<TOut, TScope>,
  paths: readonly (readonly string[])[],
  stop: AbortSignal | undefined,
): Promise<ResumableChart<TOut, TScope>> {
  const stageMap = RunTable.from(chart.stageMap);
  const subflows = RunTable.fromRecord(chart.subflows);
  const lazyCharts = new Map<string, BranchChart>();
  for (;;) {
    const mount = nextToLoad(chart.root, subflows, paths, lazyCharts);
    if (!mount) return { root: chart.root, stageMap, subflows: subflows.asRecord(), lazyCharts };
    refuseStopped(stop);
    const loaded = await lazyChart(mount, stop);
    const id = mount.subflowId!;
    installPrefixedChart(stageMap, subflows, loaded, id, prefixNodeTree(loaded.root, id));
    lazyCharts.set(id, loaded);
  }
}

/** The first lazy mount on `paths` that is not in `loaded`. A path the chart cannot walk is left for the plan to refuse. */
function nextToLoad<TOut, TScope>(
  root: StageNode<TOut, TScope>,
  subflows: RunTable<Definition<TOut, TScope>>,
  paths: readonly (readonly string[])[],
  loaded: ReadonlyMap<string, BranchChart>,
): StageNode<TOut, TScope> | undefined {
  for (const path of paths) {
    let graph: StageNode<TOut, TScope> | undefined = root;
    for (const id of path) {
      const mount: StageNode<TOut, TScope> | undefined = graph && findMount(graph, id);
      if (!mount) break;
      if (mount.subflowResolver && !loaded.has(id)) return mount;
      graph = subflows.get(id)?.root;
    }
  }
  return undefined;
}
