/**
 * getSubtreeSnapshot — navigate an execution snapshot tree by subflow path.
 *
 * Given a RuntimeSnapshot and a slash-separated path of subflow IDs,
 * returns the subtree rooted at that subflow. Useful for LLM drill-down:
 * instead of dumping the full trace, fetch only the relevant subtree.
 *
 * Usage:
 *   const snapshot = executor.getSnapshot();
 *
 *   // Top-level subflow
 *   getSubtreeSnapshot(snapshot, 'sf-payment');
 *
 *   // Nested subflow (payment → validation)
 *   getSubtreeSnapshot(snapshot, 'sf-payment/sf-validation');
 *
 *   // Returns undefined if path not found
 *   getSubtreeSnapshot(snapshot, 'nonexistent'); // undefined
 *
 *   // Discover available paths
 *   listSubflowPaths(snapshot); // ['sf-payment', 'sf-payment/sf-validation']
 */

import { idPathSegments as pathSegments, isExecutionKey, joinPath, splitStageId } from 'foottrace';

import { isDevMode } from '../devMode.js';
import type { CombinedNarrativeEntry } from '../engine/narrative/narrativeTypes.js';
import type { StageSnapshot } from '../memory/frameTypes.js';
import type { RuntimeSnapshot } from './ExecutionRuntime.js';

/** The result of navigating to a subtree within a snapshot. */
export interface SubtreeSnapshot {
  /** The subflow ID that was matched (last segment of the path). */
  readonly subflowId: string;
  /** The execution tree rooted at this subflow. */
  readonly executionTree: StageSnapshot;
  /** Shared state scoped to this subflow (from subflowResults if available). */
  readonly sharedState?: Record<string, unknown>;
  /**
   * The subflow's OWN commit log (`treeContext.history`) — the per-subflow audit trail.
   * This is the public door to a subflow's commits (the run-level `commitLog` carries only
   * the subflow's MOUNT boundary, not its inner stages — subflows run in isolated runtimes;
   * see docs/design/subflow-commit-visibility.md). `findLastWriter`/`causalChain`/
   * `commitValueAt` can run PER-SCOPE over this. Absent when `subflowResults` was not
   * populated. For a LOOPING subflow this is the LAST iteration; address a specific
   * iteration by passing its mount `runtimeStageId` as the path.
   */
  readonly history?: readonly unknown[];
  /**
   * The subflow's OWN fold base — the state its isolated runtime started from,
   * before its first commit (`treeContext.initialState`). Pair it with
   * `history` to fold the subflow's state at any of its commits:
   * `stateAt(subtree, i)` from `foottrace` reads exactly these two
   * fields. Normally `{}` — a subflow's `inputMapper` seed is its first
   * COMMIT, not a pre-run base.
   */
  readonly initialState?: Record<string, unknown>;
  /** Narrative entries scoped to this subflow (between entry/exit events). */
  readonly narrativeEntries?: CombinedNarrativeEntry[];
}

/**
 * Takes the record of one inner flow out of the whole record.
 *
 * Navigate the execution snapshot tree by a slash-separated subflow path.
 *
 * **Implementation note:** footprintjs's SubflowExecutor stores nested subflow
 * results with composite slash-separated keys (e.g. "sf-outer/sf-inner") in
 * the flat `subflowResults` map. This function uses those keys for lookup.
 *
 * @param snapshot - The whole record, from `executor.getSnapshot()`.
 * @param path - The ids on the way to the inner flow, such as `'pay'` or `'pay/check'`.
 * @param allNarrativeEntries - The sentences of the story, from `executor.getNarrativeEntries()`. With them, you get
 *   those of the inner flow too.
 * @returns the matching SubtreeSnapshot, or `undefined` if the path is not found
 */
export function getSubtreeSnapshot(
  snapshot: RuntimeSnapshot,
  path: string,
  allNarrativeEntries?: CombinedNarrativeEntry[],
): SubtreeSnapshot | undefined {
  if (!snapshot || !path) return undefined;

  const normalizedPath = joinPath(...pathSegments(path));
  if (!normalizedPath) return undefined;

  const subflowResults = snapshot.subflowResults;
  const lastSegment = splitStageId(normalizedPath).localStageId;

  // Strategy 1: Direct lookup in subflowResults by full path.
  // SubflowExecutor stores nested results with composite slash-separated keys.
  if (subflowResults && subflowResults[normalizedPath]) {
    const sfResult = subflowResults[normalizedPath] as Record<string, unknown>;
    const treeCtx = sfResult.treeContext as Record<string, unknown> | undefined;

    return {
      subflowId: lastSegment,
      executionTree:
        (treeCtx?.stageContexts as unknown as StageSnapshot) ?? findSubflowInTree(snapshot.executionTree, lastSegment),
      sharedState: treeCtx?.globalContext as Record<string, unknown> | undefined,
      history: treeCtx?.history as readonly unknown[] | undefined,
      initialState: treeCtx?.initialState as Record<string, unknown> | undefined,
      narrativeEntries: allNarrativeEntries ? extractScopedNarrative(allNarrativeEntries, lastSegment) : undefined,
    };
  }

  // Strategy 2: Find the node in the execution tree by subflowId.
  // This path lacks sharedState (subflowResults was not populated).
  // This typically means the executor ran without subflow result enrichment.
  const foundNode = findSubflowInTree(snapshot.executionTree, lastSegment);
  if (!foundNode) return undefined;

  if (isDevMode()) {
    console.warn(
      `[footprint] getSubtreeSnapshot('${normalizedPath}'): subflowResults not populated — ` +
        'sharedState will be undefined. The subflow may not have completed, ' +
        'or its outputMapper did not write back to the parent scope.',
    );
  }

  return {
    subflowId: lastSegment,
    executionTree: foundNode,
    sharedState: undefined,
    narrativeEntries: allNarrativeEntries ? extractScopedNarrative(allNarrativeEntries, lastSegment) : undefined,
  };
}

/**
 * Lists the inner flows that are in a record.
 *
 * List all available subflow paths in a snapshot.
 *
 * Returns the keys from `subflowResults`, which are slash-separated
 * subflow ID paths (e.g. `["sf-payment", "sf-outer/sf-inner"]`).
 * Useful for discovery — an LLM or UI can enumerate available drill-down targets.
 *
 * @param snapshot - The whole record, from `executor.getSnapshot()`.
 * @returns array of available subflow paths, empty if none
 */
export function listSubflowPaths(snapshot: RuntimeSnapshot): string[] {
  if (!snapshot?.subflowResults) return [];
  // `subflowResults` is dual-keyed (design: subflow-commit-visibility): subflow PATHS plus
  // per-iteration mount `runtimeStageId`s (which contain '#'). This function's contract is
  // path-only, so filter the '#' keys out — addressing a specific iteration is done by passing
  // its runtimeStageId straight to getSubtreeSnapshot.
  return Object.keys(snapshot.subflowResults).filter((k) => !isExecutionKey(k));
}

/**
 * Extract narrative entries scoped to a specific subflow.
 * Filters by entry.subflowId field (set by CombinedNarrativeRecorder during traversal).
 * Also includes the subflow entry/exit marker entries themselves.
 */
function extractScopedNarrative(entries: CombinedNarrativeEntry[], path: string): CombinedNarrativeEntry[] {
  // The last segment of the path is the subflowId stored on entries
  const subflowId = splitStageId(path).localStageId;
  return entries.filter((entry) => {
    // Include entries whose subflowId matches (events emitted while inside this subflow)
    if (entry.subflowId === subflowId) return true;
    // Also include the subflow entry/exit markers (they carry the parent subflowId or undefined)
    if (entry.type === 'subflow' && entry.stageId === subflowId) return true;
    return false;
  });
}

/**
 * Find a subflow node in the execution tree by searching for a node
 * whose subflowId matches.
 * Searches depth-first through `next` and `children` links.
 */
function findSubflowInTree(node: StageSnapshot | undefined, subflowId: string): StageSnapshot | undefined {
  if (!node) return undefined;

  if (node.subflowId === subflowId) return node;

  if (node.children) {
    for (const child of node.children) {
      const found = findSubflowInTree(child, subflowId);
      if (found) return found;
    }
  }

  if (node.next) {
    return findSubflowInTree(node.next, subflowId);
  }

  return undefined;
}
