import { joinPath } from 'foottrace';

import { prefixNodeTree } from '../graph/prefixNodeTree.js';
import type { StageFunction, StageNode } from '../types.js';
import type { RunTable } from './runTable.js';

/**
 * Put a chart that arrives while a run is on its way into the run's tables, under its mount's id: a lazy chart, or one
 * branch of a batch. `replace`: a branch made anew takes the place of the one before it.
 */
export function installPrefixedChart<TOut, TScope>(
  stageMap: RunTable<StageFunction<TOut, TScope>>,
  definitions: RunTable<{ root: StageNode<TOut, TScope> }>,
  chart: {
    stageMap: ReadonlyMap<string, StageFunction<TOut, TScope>>;
    subflows?: Record<string, { root: StageNode }>;
  },
  prefix: string,
  prefixedRoot: StageNode<TOut, TScope>,
  replace?: true,
): void {
  definitions.set(prefix, { root: prefixedRoot });
  mergeSubflowBindings(stageMap, definitions, chart, prefix, replace);
}

/** A returned graph registers its existing keys; lazy and generated graphs install prefixed keys. */
export function mergeSubflowBindings<TOut, TScope>(
  stageMap: RunTable<StageFunction<TOut, TScope>>,
  definitions: RunTable<{ root: StageNode<TOut, TScope> }>,
  chart: {
    stageMap?: ReadonlyMap<string, StageFunction<TOut, TScope>>;
    subflows?: Record<string, { root: StageNode }>;
  },
  prefix?: string,
  replace?: true,
): void {
  // Returned graphs take a snapshot of the entries. Lazy and generated graphs use
  // the authored iterator and require a stage map.
  const stages = prefix ? chart.stageMap! : chart.stageMap ? Array.from(chart.stageMap.entries()) : [];
  for (const [key, fn] of stages) {
    const id = prefix ? joinPath(prefix, key) : key;
    if (replace || !stageMap.has(id)) stageMap.set(id, fn);
  }
  if (chart.subflows) {
    for (const [key, def] of Object.entries(chart.subflows)) {
      const id = prefix ? joinPath(prefix, key) : key;
      if (replace || !definitions.get(id))
        definitions.set(
          id,
          prefix
            ? { root: prefixNodeTree(def.root as StageNode<TOut, TScope>, prefix) }
            : (def as { root: StageNode<TOut, TScope> }),
        );
    }
  }
}
