import { joinPath } from 'foottrace';

import { prefixNodeTree } from '../graph/prefixNodeTree.js';
import type { StageFunction, StageNode } from '../types.js';

/** A returned graph registers its existing keys; lazy and generated graphs install prefixed keys. */
export function mergeSubflowBindings<TOut, TScope>(
  stageMap: Map<string, StageFunction<TOut, TScope>>,
  definitions: Record<string, { root: StageNode<TOut, TScope> }>,
  chart: {
    stageMap?: ReadonlyMap<string, StageFunction<TOut, TScope>>;
    subflows?: Record<string, { root: StageNode }>;
  },
  readPrefix?: () => string,
  replace?: true,
): void {
  // Returned graphs take a snapshot of the entries. Lazy and generated graphs use
  // the authored iterator and require a stage map.
  const stages = readPrefix ? chart.stageMap! : chart.stageMap ? Array.from(chart.stageMap.entries()) : [];
  for (const [key, fn] of stages) {
    const id = readPrefix ? joinPath(readPrefix(), key) : key;
    if (replace || !stageMap.has(id)) stageMap.set(id, fn);
  }
  if (chart.subflows) {
    for (const [key, def] of Object.entries(chart.subflows)) {
      const id = readPrefix ? joinPath(readPrefix(), key) : key;
      if (replace || !definitions[id])
        definitions[id] = readPrefix
          ? { root: prefixNodeTree(def.root as StageNode<TOut, TScope>, readPrefix()) }
          : (def as { root: StageNode<TOut, TScope> });
    }
  }
}
