/**
 * RuntimeStructureManager — Mutable structure tracking for visualization.
 *
 * During execution, dynamic events (new children, subflows, next chains,
 * loop iterations) modify the pipeline. This manager keeps a serialized
 * structure in sync so consumers get the complete picture.
 *
 * Deep-clones build-time structure at init, then maintains O(1) lookup map.
 */

import { readDeclaredOutsideInputs } from '../../attempt/outsideInputNames.js';
import { isDevMode } from '../../devMode.js';
import { catchErrorOf } from '../../errors/caughtError.js';
import type { StageNode } from '../graph/StageNode.js';
import type { SerializedPipelineStructure } from '../types.js';

/**
 * Compute the node type from node properties.
 * Used by RuntimeStructureManager for serialization.
 */
export function computeNodeType(
  node: StageNode,
): 'stage' | 'decider' | 'selector' | 'fork' | 'streaming' | 'subflow' | 'loop' {
  // Loop back-edge nodes are spec stubs — they are not executable stages.
  // (Runtime: StageNode.isLoopRef; Spec: SerializedPipelineStructure.isLoopReference)
  if (node.isLoopRef) return 'loop';
  if (node.isSubflowRoot) return 'subflow';
  // A parallel-for-each node fans out one branch per item — it IS a fork, and
  // it says so in the ONE mapping the compiler cannot check for us. It carries
  // no static `children`, so without this line it would serialize as 'stage'
  // and every consumer would render a fan-out as a plain step. The
  // "one branch per item" detail rides the `isDynamicParallel` flag instead of
  // a new type, so existing `switch (type)` consumers keep working.
  if (node.isDynamicParallel) return 'fork';
  if (node.selectorFn) return 'selector';
  // nextNodeSelector is an output-based routing function (not scope-based), grouped with
  // deciderFn as 'decider' rather than 'selector'. The two branches differ in what they
  // read (output vs scope) but both represent a conditional branch decision. Revisit in a
  // future cleanup once the distinction is user-visible in the UI.
  if (node.nextNodeSelector || node.deciderFn) return 'decider';
  if (node.isStreaming) return 'streaming';

  const hasDynamicChildren = Boolean(node.children?.length && node.fn);
  if (node.children && node.children.length > 0 && !hasDynamicChildren) return 'fork';

  return 'stage';
}

export class RuntimeStructureManager {
  private runtimePipelineStructure?: SerializedPipelineStructure;
  private structureNodeMap: Map<string, SerializedPipelineStructure> = new Map();

  /** Initialize from build-time structure. Deep-clones via JSON round-trip. */
  init(buildTimeStructure?: SerializedPipelineStructure): void {
    if (!buildTimeStructure) return;
    try {
      this.runtimePipelineStructure = JSON.parse(JSON.stringify(buildTimeStructure));
    } catch {
      // Non-serializable build-time structure — skip runtime tracking gracefully.
      return;
    }
    this.buildNodeMap(this.runtimePipelineStructure!);
  }

  /** Returns the current runtime structure (mutated during execution). */
  getStructure(): SerializedPipelineStructure | undefined {
    return this.runtimePipelineStructure;
  }

  private static readonly MAX_NODE_MAP_DEPTH = 500;

  /**
   * Registers all nodes in the O(1) lookup map. Walks with an explicit stack
   * (like the traverser's `buildNodeIdMap`), in pre-order: a node, its
   * children, its `next`, then its subflow structure. A later node with the
   * same id replaces an earlier one. A `next` hop adds no depth, so a chain
   * of any length is mapped; children and subflow structures nest one level
   * each, capped at MAX_NODE_MAP_DEPTH. A node object already visited is
   * skipped, so a cyclic structure ends.
   */
  private buildNodeMap(root: SerializedPipelineStructure): void {
    const visited = new Set<SerializedPipelineStructure>();
    const stack: Array<{ node: SerializedPipelineStructure; depth: number }> = [{ node: root, depth: 0 }];
    while (stack.length > 0) {
      const { node, depth } = stack.pop()!;
      // Guard against pathologically deep or cyclic structures injected into buildTimeStructure.
      // Normal builder-produced charts are naturally bounded well below this limit.
      if (depth > RuntimeStructureManager.MAX_NODE_MAP_DEPTH || visited.has(node)) continue;
      visited.add(node);
      this.structureNodeMap.set(node.id, node);

      // Push in reverse visit order (LIFO): subflow, next, then children reversed.
      if (node.subflowStructure) stack.push({ node: node.subflowStructure, depth: depth + 1 });
      if (node.next) stack.push({ node: node.next, depth });
      if (node.children) {
        for (let i = node.children.length - 1; i >= 0; i--) stack.push({ node: node.children[i], depth: depth + 1 });
      }
    }
  }

  /** Convert a runtime StageNode into a SerializedPipelineStructure node. */
  stageNodeToStructure(node: StageNode): SerializedPipelineStructure {
    const structure: SerializedPipelineStructure = {
      name: node.name,
      id: node.id,
      type: computeNodeType(node),
      description: node.description,
    };

    if (node.isStreaming) {
      structure.isStreaming = true;
      structure.streamId = node.streamId;
    }

    // Declared tags (9.21.0): the Map advertises the vocabulary, and a node
    // resolved at run time (a lazy subflow, a dynamic-subflow return) has
    // only THIS builder to advertise it. Absent when the node declares none.
    if (node.tags?.length) structure.tags = [...node.tags];
    const catchError = catchErrorOf(node);
    if (catchError) structure.catchError = { into: catchError.into };
    const outsideInputs = readDeclaredOutsideInputs(node);
    if (outsideInputs) structure.outsideInputs = [...outsideInputs];

    if (node.isSubflowRoot) {
      structure.isSubflowRoot = true;
      structure.subflowId = node.subflowId;
      structure.subflowName = node.subflowName;
    }

    if (node.deciderFn) {
      structure.hasDecider = true;
      structure.branchIds = node.children?.map((c) => c.id);
    }

    if (node.selectorFn || node.nextNodeSelector) {
      structure.hasSelector = true;
      structure.branchIds = node.children?.map((c) => c.id);
    }

    if (node.children?.length) {
      structure.children = node.children.map((c) => this.stageNodeToStructure(c));
    }

    if (node.next) {
      structure.next = this.stageNodeToStructure(node.next);
    }

    if (node.subflowDef?.buildTimeStructure) {
      structure.subflowStructure = node.subflowDef.buildTimeStructure as SerializedPipelineStructure;
    }

    return structure;
  }

  /** Update structure when dynamic children are discovered at runtime. */
  updateDynamicChildren(
    parentNodeId: string,
    dynamicChildren: StageNode[],
    hasSelector?: boolean,
    hasDecider?: boolean,
  ): void {
    if (!this.runtimePipelineStructure) return;

    const parentStructure = this.structureNodeMap.get(parentNodeId);
    if (!parentStructure) {
      if (isDevMode()) {
        console.warn(
          `[footprint] RuntimeStructureManager: node '${parentNodeId}' not found in structure map — snapshot visualization may be incomplete`,
        );
      }
      return;
    }

    const childStructures = dynamicChildren.map((child) => this.stageNodeToStructure(child));
    parentStructure.children = childStructures;

    for (const childStructure of childStructures) {
      this.buildNodeMap(childStructure);
    }

    if (hasSelector) {
      parentStructure.hasSelector = true;
      parentStructure.branchIds = childStructures.map((c) => c.id);
    }

    if (hasDecider) {
      parentStructure.hasDecider = true;
      parentStructure.branchIds = childStructures.map((c) => c.id);
    }
  }

  /** Update structure when a dynamic subflow is registered at runtime. */
  updateDynamicSubflow(
    mountNodeId: string,
    subflowId: string,
    subflowName?: string,
    subflowBuildTimeStructure?: unknown,
  ): void {
    if (!this.runtimePipelineStructure) return;

    const mountStructure = this.structureNodeMap.get(mountNodeId);
    if (!mountStructure) {
      if (isDevMode()) {
        console.warn(
          `[footprint] RuntimeStructureManager: node '${mountNodeId}' not found in structure map — snapshot visualization may be incomplete`,
        );
      }
      return;
    }

    mountStructure.isSubflowRoot = true;
    mountStructure.subflowId = subflowId;

    if (subflowName !== undefined) {
      mountStructure.subflowName = subflowName;
    }

    if (subflowBuildTimeStructure) {
      // Deep-copy to prevent external mutation of the stored structure
      try {
        mountStructure.subflowStructure = JSON.parse(
          JSON.stringify(subflowBuildTimeStructure),
        ) as SerializedPipelineStructure;
        this.buildNodeMap(mountStructure.subflowStructure);
      } catch {
        // Non-serializable subflow structure — skip subflow structure tracking gracefully.
      }
    }
  }

  /** Update structure when a dynamic next chain is discovered at runtime. */
  updateDynamicNext(currentNodeId: string, dynamicNext: StageNode): void {
    if (!this.runtimePipelineStructure) return;

    const currentStructure = this.structureNodeMap.get(currentNodeId);
    if (!currentStructure) {
      if (isDevMode()) {
        console.warn(
          `[footprint] RuntimeStructureManager: node '${currentNodeId}' not found in structure map — snapshot visualization may be incomplete`,
        );
      }
      return;
    }

    const nextStructure = this.stageNodeToStructure(dynamicNext);
    currentStructure.next = nextStructure;
    this.buildNodeMap(nextStructure);
  }

  /** Update the iteration count for a node (loop support). */
  updateIterationCount(nodeId: string, count: number): void {
    if (!this.runtimePipelineStructure) return;
    const nodeStructure = this.structureNodeMap.get(nodeId);
    if (!nodeStructure) return;
    nodeStructure.iterationCount = count;
  }
}
