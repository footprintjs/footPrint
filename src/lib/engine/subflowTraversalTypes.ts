import type { TraversalResult } from './executionResults.js';
import type { StageNode } from './graph/StageNode.js';
import type { ResumedBranchTables } from './handlers/branchTables.js';
import type { ResumedBranch } from './handlers/resumedBranch.js';
import type { QueuedPause } from './handlers/ResumeEntry.js';
import type { IExecutionRuntime, StageFunction, SubflowResult } from './types.js';

/**
 * The definition a stage RETURNED for its mount (`StageNode.subflowDef`): self-contained. Its mount runs
 * its `root`, resolves the sub-flowcharts nested in it from its own `subflows`, finds its stage functions in
 * its own `stageMap` first, and is recorded with its own `buildTimeStructure`. The run's id registry keeps
 * the FIRST definition registered under an id and is asked only for what the definition does not define.
 */
export type ReturnedSubflowDefinition<TOut = any, TScope = any> = NonNullable<StageNode<TOut, TScope>['subflowDef']>;

/**
 * SubflowTraverserFactory — Creates a FlowchartTraverser for subflow execution.
 *
 * Injected into SubflowExecutor to break the circular dependency:
 * FlowchartTraverser → SubflowExecutor → FlowchartTraverser.
 *
 * The factory captures parent traverser config (stageMap, scopeFactory, narrative, etc.)
 * in a closure. SubflowExecutor calls it with subflow-specific overrides (root, runtime, input).
 * The returned traverser runs the SAME algorithm as the top-level traverser,
 * so deciders, selectors, loops, lazy subflows, and abort signals all work inside subflows.
 */
export type SubflowTraverserFactory<TOut = any, TScope = any> = (options: {
  /** Root node of the subflow (with isSubflowRoot stripped) — the graph every id inside the subflow resolves against. */
  root: StageNode<TOut, TScope>;
  /** A checked eager mount uses only these admitted compiled entries. */
  eager?: {
    stageMap: ReadonlyMap<string, StageFunction<TOut, TScope>>;
    subflows: Record<string, { root: StageNode<TOut, TScope> }>;
  };
  /** A returned definition's own stage functions and nested sub-flowcharts: they win inside its own mount. */
  definition?: Pick<ReturnedSubflowDefinition<TOut, TScope>, 'stageMap' | 'subflows'>;
  /**
   * Where the subflow's traversal starts when not at `root` — a resume's
   * one-shot re-entry (`ResumeHop.entry`): the next mount on the pause path,
   * or the paused stage's stand-in, each with its dispatcher's continuation
   * attached. Visited once, first; never resolvable by id.
   */
  entry?: StageNode<TOut, TScope>;
  /**
   * Parallel siblings' pauses waiting in this subflow (`ResumeHop.pendingPauses`,
   * 9.28.0) — raised in order once `entry`'s chain ends.
   */
  pendingPauses?: readonly QueuedPause[];
  /** The tables of branches this subflow must still build (`ResumeHop.branchTables`). */
  branchTables?: ResumedBranchTables;
  /** The branch of this subflow that `entry` is in, and what follows it (`ResumeHop.branch`). */
  branch?: ResumedBranch<TOut, TScope>;
  /** Isolated execution runtime for the subflow. */
  executionRuntime: IExecutionRuntime;
  /** Mapped input from parent scope (becomes readOnlyContext for stages). */
  readOnlyContext?: unknown;
  /** Subflow identifier — used as branchPath for narrative context. */
  subflowId?: string;
  /**
   * RFC-003 D1: runtimeStageId of the subflow MOUNT stage in the parent
   * traverser. Becomes the `parentRuntimeStageId` fallback for the subflow's
   * root stage so runtime ancestor chains cross subflow boundaries.
   */
  parentMountRuntimeStageId?: string;
}) => SubflowTraverserHandle<TOut, TScope>;

/**
 * Handle returned by SubflowTraverserFactory.
 * Provides execute() + access to nested subflow results.
 */
export interface SubflowTraverserHandle<TOut = any, TScope = any> {
  /** Execute the subflow's graph, with every kind of step the top-level traverser has. */
  execute(): Promise<TraversalResult>;
  /** Collect nested subflow results (from subflows mounted inside this subflow). */
  getSubflowResults(): Map<string, SubflowResult>;
  /**
   * Final break state of the subflow after `execute()` returns.
   *
   *   - `shouldBreak: true`  → a stage inside the subflow called
   *     `scope.$break(reason)`, stopping the subflow's own traversal.
   *   - `reason`             → the optional string passed to `$break`.
   *
   * Used by `SubflowExecutor` to implement `SubflowMountOptions.propagateBreak`:
   * if the mount opts in AND the subflow broke, the parent's break flag is
   * forwarded.
   */
  getBreakState(): { shouldBreak: boolean; reason?: string };
}
