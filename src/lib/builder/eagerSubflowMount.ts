import { joinPath } from 'foottrace';

import {
  type CompilerBorrow,
  type NativeStageCompiler,
  nativeMountPort,
  unavailableMountSettlement,
} from '../memory/nativeMountPort.js';
import type { FlowChartBuilder } from './FlowChartBuilder.js';
import type { FlowChart, StageFunction, StageNode } from './types.js';

export function mergeEagerStageMap<TOut, TScope>(
  destination: Map<string, StageFunction<TOut, TScope>>,
  other: Iterable<readonly [string, StageFunction<TOut, TScope>]>,
  prefix?: string,
): void {
  for (const [k, v] of other) {
    const key = prefix ? joinPath(prefix, k) : k;
    if (destination.has(key)) {
      const existing = destination.get(key);
      if (existing !== v) throw new Error(`[FlowChartBuilder] stageMap collision while mounting flowchart at '${key}'`);
    } else {
      destination.set(key, v);
    }
  }
}

/**
 * THE mount of a subflow chart under `id` (F10) — every eager mount site
 * (`addSubFlowChart`, `addSubFlowChartNext`, a decider/selector
 * `addSubFlowChartBranch`) goes through it, and it is the one caller of the
 * prefixer. In order: claim `id` (`_claimFreshId` — refused when another
 * stage, functionless stage, claimed id or generated fork node holds it; a
 * prior subflow mount under the same id is the one exception, it already
 * holds the claim — see `_registerSubflowDef`); register the chart's prefixed root under `id`;
 * `place` the mount's own node + spec and fire its structure events; merge
 * the chart's stage map under `id`; register its nested subflows under
 * `id/<key>` (a key already registered is kept).
 */
export function mountEagerSubflow<TOut, TScope>(
  builder: FlowChartBuilder<TOut, TScope>,
  compiler: NativeStageCompiler | undefined,
  stageMap: Map<string, StageFunction<TOut, TScope>>,
  id: string,
  subflow: FlowChart<any, any>,
  place: () => StageNode<TOut, TScope> | void,
  claim: () => void,
): void {
  const install = (borrowed?: CompilerBorrow) => {
    const fresh = !builder._subflowDefs.has(id);
    if (borrowed && !fresh) unavailableMountSettlement();
    if (fresh) claim();
    const prefixed = (root: StageNode<TOut, TScope>) => {
      const copy = builder._prefixNodeTree(root, id);
      borrowed?.copied(root, copy);
      return copy;
    };
    builder._registerSubflowDef(id, prefixed((borrowed?.root as StageNode<TOut, TScope> | undefined) ?? subflow.root));
    const placement = place();
    const verified = borrowed?.read();
    builder._mergeStageMap(
      (verified?.stages as readonly (readonly [string, StageFunction<TOut, TScope>])[] | undefined) ?? subflow.stageMap,
      id,
    );
    let unambiguous = fresh;
    for (const [key, def] of verified?.definitions ?? Object.entries(subflow.subflows ?? {})) {
      const prefixedKey = joinPath(id, key);
      if (!builder._subflowDefs.has(prefixedKey)) {
        builder._subflowDefs.set(prefixedKey, { root: prefixed(def.root as StageNode<TOut, TScope>) });
      } else unambiguous = false;
    }
    if (placement)
      nativeMountPort.registerEagerBranch?.(builder, placement, stageMap, builder._subflowDefs, unambiguous);
  };
  if (compiler) compiler.mount(subflow, install);
  else install();
}
