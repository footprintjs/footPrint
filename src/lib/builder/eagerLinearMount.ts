import type { StageNode } from '../engine/graph/StageNode.js';
import type { SubflowMountOptions } from '../engine/types.js';
import type { SerializedPipelineStructure } from './types.js';

/** The authored node and structural projection of one eager linear mount. */
export function eagerLinearMount<TOut, TScope>(
  id: string,
  name: string,
  subflowStructure: SerializedPipelineStructure,
  options: SubflowMountOptions | undefined,
) {
  const node: StageNode<TOut, TScope> = { name, id, isSubflowRoot: true, subflowId: id, subflowName: name };
  if (options) node.subflowMountOptions = options;
  const spec: SerializedPipelineStructure = {
    name,
    type: 'stage',
    id,
    isSubflowRoot: true,
    subflowId: id,
    subflowName: name,
    subflowStructure,
  };
  return { node, spec };
}
