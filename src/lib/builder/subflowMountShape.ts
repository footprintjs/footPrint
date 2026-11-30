import type { StageNode } from '../engine/graph/StageNode.js';
import type { SubflowMountOptions } from '../engine/types.js';
import type { SerializedPipelineStructure } from './types.js';

type NodeSlots<TOut, TScope> = Pick<StageNode<TOut, TScope>, 'subflowResolver'>;
type SpecSlots = Pick<
  SerializedPipelineStructure,
  'subflowStructure' | 'isLazy' | 'isParallelChild' | 'parallelGroupId'
>;

/** The authored node keeps its branch id before the subflow identity. */
export function subflowMountNode<TOut, TScope>(
  id: string,
  name: string,
  options?: SubflowMountOptions,
  branch = false,
  slots?: NodeSlots<TOut, TScope>,
): StageNode<TOut, TScope> {
  const node: StageNode<TOut, TScope> = {
    name,
    id,
    ...(branch && { branchId: id }),
    isSubflowRoot: true,
    subflowId: id,
    subflowName: name,
    ...slots,
  };
  if (options) node.subflowMountOptions = options;
  return node;
}

/** Keep the published structure in its existing property order for both eager and lazy mounts. */
export function subflowMountSpec(id: string, name: string, slots: SpecSlots): SerializedPipelineStructure {
  return { name, type: 'stage', id, isSubflowRoot: true, subflowId: id, subflowName: name, ...slots };
}
