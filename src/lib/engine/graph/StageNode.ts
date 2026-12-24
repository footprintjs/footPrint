/**
 * StageNode — The graph node type for flowchart traversal.
 *
 * Defines the shape of each node in the flowchart DAG:
 * - Linear continuation via `next` (linked list traversal)
 * - Parallel fan-out via `children` (fork)
 * - Conditional branching via `deciderFn` (single-choice) or `selectorFn` (multi-choice)
 * - Back-edges via dynamic next (loop)
 * - Isolated sub-traversals via `isSubflowRoot` (subflow)
 */

import type { CatchErrorConfig } from '../../errors/caughtError.js';
import type {
  BranchChart,
  ParallelForEachConfig,
  RetryPolicy,
  StageFunction,
  StageTouches,
  SubflowMountOptions,
} from '../types.js';

/**
 * Resume function for pausable stages.
 * Unlike StageFunction, the 2nd argument is the resume input (not breakFn).
 */
export type ResumeFn<TScope = any, TInput = unknown> = (scope: TScope, input: TInput) => Promise<void> | void;

// ---------------------------------------------------------------------------
// Decider + Selector
// ---------------------------------------------------------------------------

/** Picks exactly ONE child by ID. Conditional branch (if/switch). */
export type Decider = (nodeArgs: any) => string | Promise<string>;

/**
 * Picks ONE OR MORE children by ID. Filtered fan-out.
 * - Single string: behaves like Decider
 * - Array: selected children execute in parallel
 * - Empty array: skip all children
 */
export type Selector = (nodeArgs: any) => string | string[] | Promise<string | string[]>;

// ---------------------------------------------------------------------------
// StageNode
// ---------------------------------------------------------------------------

export type StageNode<TOut = any, TScope = any> = {
  /** Human-readable stage name; also used as the stageMap key */
  name: string;
  /** Stable identifier for visualization matching and branch aggregation. */
  id: string;
  /** Original branch identifier as supplied to addFunctionBranch() / addSubFlowChartBranch().
   *  When a subflow prefix is applied to the node tree, this field preserves the
   *  unprefixed ID so handlers can match against the value returned by user decider/selector functions. */
  branchId?: string;
  /** Description of what this stage does. Used for narrative and tool descriptions. */
  description?: string;

  // ── Continuation pointers ──

  /** Linear continuation (linked list next pointer) */
  next?: StageNode<TOut, TScope>;
  /** Parallel children (fork fan-out) */
  children?: StageNode<TOut, TScope>[];

  // ── Branching ──

  /** Output-based selector: picks subset of children */
  nextNodeSelector?: Selector;
  /** When true, fn IS a scope-based decider that returns a branch ID string */
  deciderFn?: boolean;
  /** When true, fn IS a scope-based selector that returns branch ID(s) */
  selectorFn?: boolean;

  // ── Stage function ──

  /** Embedded function; otherwise resolved from stageMap by `name` */
  fn?: StageFunction<TOut, TScope>;

  // ── Streaming ──

  /** When true, Pipeline injects a streamCallback as 3rd parameter */
  isStreaming?: boolean;
  /** Unique stream identifier for routing tokens */
  streamId?: string;

  // ── Subflow ──

  /** True if this is the root node of a mounted subflow */
  isSubflowRoot?: boolean;
  /** Mount id of the subflow (e.g., "llm-core") */
  subflowId?: string;
  /** Display name of the subflow */
  subflowName?: string;
  /** Reference key into the subflows dictionary */
  $ref?: string;
  /** Unique identifier for this mount instance */
  mountId?: string;
  /** Input/output mapping options for subflows */
  subflowMountOptions?: SubflowMountOptions;
  /** When true, the first parallel child to fail stops the others and is what the fan-out rejects with. */
  failFast?: boolean;

  // ── Parallel-for-each (dynamic fan-out) ──

  /**
   * True when this node fans out one branch PER ITEM, with the branch count
   * decided at runtime from the payload (`addParallelForEach`). A flag, not a
   * node type — kinds are flags here, and the serialized `type` stays `'fork'`
   * because a fan-out is what it is. Design: docs/design/execution-control.md.
   */
  isDynamicParallel?: boolean;
  /** The runtime fan-out config. Present exactly when `isDynamicParallel` is true. */
  parallelForEach?: ParallelForEachConfig<any, TScope>;

  // ── Retry ──

  /**
   * Declarative retry policy for THIS stage's function. A POLICY, not a stage
   * kind — the node's serialized `type` is unchanged (the same call the engine
   * makes for `isPausable`/`isStreaming`).
   *
   * Honoured by `FlowchartTraverser.executeStage`, the one funnel every stage
   * function passes through, so it applies uniformly to linear, streaming,
   * pausable, decider, selector, fork-child and subflow-internal stages.
   * See {@link RetryPolicy}.
   */
  retry?: RetryPolicy;

  // ── Side effects ──

  /**
   * The outside system this stage changes, and the rule for its idempotency key (10.1, design §3.3). A POLICY-like
   * field, the `retry` / `tags` precedent: no node kind, no `computeNodeType` edit, and the prefixer's
   * `{ ...node }` spread carries it through subflow prefixing. Lands only through
   * `FlowChartBuilder · applyTouches`; a touching stage that may retry without a key rule is refused there, at the
   * run-time door for a returned node, and at the stage. Honoured by `FlowchartTraverser · executeStage`: the key
   * is computed once per execution, every attempt records its `effect`, and a series that ends without an answer after any attempt of unknown effect fails
   * the stage with `UnknownEffectError`. See {@link StageTouches}.
   */
  touches?: StageTouches;

  // ── Failure ──

  /**
   * Keep this step's error in state under `into`, and go on with the next step. A POLICY-like field, as `retry` is.
   * The builder puts it here in one place (`builder/effectDeclarations.ts · applyCatchError`), and a node a step returns
   * at run time may carry it itself. The traverser stamps it on the step's frame; what it keeps, and what it never
   * keeps, is `handlers/keptError.ts`. On a mount it is the mount's own, for any failure of
   * the sub-flow. See {@link CatchErrorConfig}.
   */
  catchError?: CatchErrorConfig;

  // ── Declared tags ──

  /**
   * Declared tags (9.21.0) — the NAMES the author put on this stage at build
   * time. A POLICY-like field, not a kind: no `computeNodeType` edit, no
   * type-union site, and both prefixer twins spread `{ ...node }` so the field
   * rides subflow prefixing untouched.
   *
   * `FlowchartTraverser.executeNodeStep` stamps it on the stage's
   * `StageContext` beside `runtimeStageId`; `StageContext.commit` records it
   * on the bundle (`CommitBundle.tags`) exactly once per execution. Never a
   * value — a runtime string could carry data past every redaction point —
   * and refused at build when empty, non-string, or carrying the reserved
   * branch-segment marker. See `FlowChartBuilder.tag`.
   */
  tags?: readonly string[];

  /** Public names declared by the author for this stage's outside inputs. */
  outsideInputs?: readonly string[];

  // ── Pause/Resume ──

  /** When true, this stage can pause execution (PausableHandler pattern). */
  isPausable?: boolean;
  /** Resume function — called instead of fn when resuming a paused stage. */
  resumeFn?: ResumeFn<TScope>;

  /**
   * True if this node is a back-edge reference created by loopTo() — not an executable stage.
   * Serialization equivalent: `SerializedPipelineStructure.isLoopReference` (different name
   * to distinguish runtime graph field from the JSON-safe spec field).
   */
  isLoopRef?: boolean;

  /** Inline subflow definition for dynamic subflow attachment. */
  subflowDef?: {
    root: StageNode;
    stageMap?: Map<string, StageFunction<TOut, TScope>>;
    buildTimeStructure?: unknown;
    subflows?: Record<string, { root: StageNode }>;
  };

  /** Gives a lazy mount's chart, or a promise of it, when a run first reaches the mount
   *  (`addLazySubFlowChart`, `addLazySubFlowChartNext`, `addLazySubFlowChartBranch`).
   *  A run asks on its first visit, and keeps the chart. It asks again after a load that failed, and when a second path
   *  reaches the mount while it still loads. A mount inside another subflow is asked for on each entry of that
   *  subflow. A resume of a question asked inside the chart asks for it first. */
  subflowResolver?: () => BranchChart | PromiseLike<BranchChart>;
};

// ---------------------------------------------------------------------------
// isStageNodeReturn — duck-typing detection for dynamic continuation
// ---------------------------------------------------------------------------

/**
 * Detects if a stage output is a StageNode for dynamic continuation.
 *
 * Uses duck-typing: must have `name` (string) AND at least one continuation
 * property (non-empty children, next, nextNodeSelector, or isSubflowRoot).
 *
 * `isSubflowRoot` counts as continuation because subflow execution is a form of continuation.
 *
 * Safely handles proxy objects (e.g., Zod scope) that may throw on property access.
 */
export function isStageNodeReturn(output: unknown): output is StageNode {
  if (!output || typeof output !== 'object') return false;

  try {
    const obj = output as Record<string, unknown>;
    if (typeof obj.name !== 'string') return false;

    const hasContinuation =
      (Array.isArray(obj.children) && obj.children.length > 0) ||
      obj.next !== undefined ||
      typeof obj.nextNodeSelector === 'function' ||
      obj.isSubflowRoot === true;

    return hasContinuation;
  } catch {
    return false;
  }
}

/** Shallow spread semantics, with outside-input evidence taken only from an own data slot. */
export function copyStageNode<N extends StageNode>(node: N): N {
  const copy = {} as N;
  for (const key of Reflect.ownKeys(node)) {
    let value: unknown;
    if (key === 'outsideInputs') {
      try {
        const descriptor = Object.getOwnPropertyDescriptor(node, key);
        if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) continue;
        value = descriptor.value;
      } catch {
        continue;
      }
    } else {
      if (!Object.prototype.propertyIsEnumerable.call(node, key)) continue;
      value = Reflect.get(node, key);
    }
    Object.defineProperty(copy, key, { value, configurable: true, enumerable: true, writable: true });
  }
  return copy;
}
