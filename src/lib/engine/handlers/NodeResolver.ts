/**
 * NodeResolver — DFS node lookup + subflow reference resolution.
 *
 * Responsibilities:
 * - Find nodes by ID via recursive depth-first search (for back-edge/loop support)
 * - Resolve subflow reference nodes to actual subflow structures
 */

import { nativeMountPort } from '../../memory/nativeMountPort.js';
import { type StageNode, copyStageNode } from '../graph/StageNode.js';
import type { HandlerDeps } from '../types.js';

export class NodeResolver<TOut = any, TScope = any> {
  private readonly nodeIdMap: Map<string, StageNode<TOut, TScope>>;
  private readonly getEffectiveChildren?: (node: StageNode<TOut, TScope>) => StageNode<TOut, TScope>[] | undefined;

  constructor(
    private deps: HandlerDeps<TOut, TScope>,
    nodeIdMap?: Map<string, StageNode<TOut, TScope>>,
    /**
     * Overlay-aware children accessor injected by the traverser. The DFS
     * fallback resolves loop targets against the LIVE runtime shape — a node
     * patched by a dynamic StageNode return carries its children in the
     * traverser-local overlay, not on the shared built-chart node.
     */
    getEffectiveChildren?: (node: StageNode<TOut, TScope>) => StageNode<TOut, TScope>[] | undefined,
  ) {
    this.nodeIdMap = nodeIdMap ?? new Map();
    this.getEffectiveChildren = getEffectiveChildren;
  }

  /**
   * O(1) node lookup via pre-built ID map.
   * Falls back to DFS from startNode (for dynamic nodes added at runtime
   * or subflow-local lookups that use an explicit startNode).
   */
  findNodeById(nodeId: string, startNode?: StageNode<TOut, TScope>): StageNode<TOut, TScope> | undefined {
    // Fast path: O(1) map lookup (only valid for root-level graph, not subflow-local)
    if (!startNode) {
      const mapped = this.nodeIdMap.get(nodeId);
      if (mapped) return mapped;
    }

    // Fallback: DFS from startNode (subflow-local or dynamic nodes not in the map)
    return this._dfs(nodeId, startNode ?? this.deps.root);
  }

  /**
   * DFS search for a node by ID.
   * Used as fallback when the node is not in the pre-built map.
   */
  private _dfs(nodeId: string, node: StageNode<TOut, TScope>): StageNode<TOut, TScope> | undefined {
    if (node.isLoopRef) return undefined;
    if (node.id === nodeId) return node;

    const children = this.getEffectiveChildren ? this.getEffectiveChildren(node) : node.children;
    if (children) {
      for (const child of children) {
        const found = this._dfs(nodeId, child);
        if (found) return found;
      }
    }

    if (node.next) {
      const found = this._dfs(nodeId, node.next);
      if (found) return found;
    }

    return undefined;
  }

  /**
   * Resolve a subflow reference node to its actual structure.
   *
   * Reference nodes are lightweight placeholders (isSubflowRoot but no fn/children).
   * The actual structure lives in the subflows dictionary.
   */
  resolveSubflowReference(node: StageNode<TOut, TScope>, inBoundChild = false): StageNode<TOut, TScope> {
    const boundRoot = nativeMountPort.eagerRoot?.(node, inBoundChild) as StageNode<TOut, TScope> | undefined;
    if (boundRoot) return this.mountOf(node, boundRoot);
    // Already has structure — not a reference
    if (node.fn || (node.children && node.children.length > 0)) return node;

    if (!this.deps.subflows) return node;

    // Try multiple keys in order of preference
    const keysToTry = [node.subflowId, node.subflowName, node.name].filter(Boolean) as string[];
    let subflowDef: { root: StageNode<TOut, TScope> } | undefined;

    for (const key of keysToTry) {
      if (this.deps.subflows[key]) {
        subflowDef = this.deps.subflows[key];
        break;
      }
    }

    if (!subflowDef) {
      this.deps.logger.info(
        `Subflow not found in dictionary for node '${node.name}' (tried keys: ${keysToTry.join(', ')})`,
      );
      return node;
    }

    return this.mountOf(node, subflowDef.root);
  }

  /**
   * The node a mount runs: the definition's `root` under the mount's own identity.
   * `resolveSubflowReference` builds it from the dictionary; a stage that RETURNS a
   * sub-flowchart hands its definition's root here directly (`FlowchartTraverser`, Phase 0).
   *
   * `id` comes from the inner root (the actual stage identity for trace matching),
   * not the mount node (which is the subflow entry point in the parent).
   */
  mountOf(node: StageNode<TOut, TScope>, root: StageNode<TOut, TScope>): StageNode<TOut, TScope> {
    const mounted = copyStageNode(root);
    mounted.isSubflowRoot = node.isSubflowRoot;
    mounted.subflowId = node.subflowId;
    mounted.subflowName = node.subflowName;
    mounted.id = root.id || node.id;
    mounted.subflowMountOptions = node.subflowMountOptions || root.subflowMountOptions;
    nativeMountPort.resolve?.(node, mounted, this.deps);
    return mounted;
  }
}
