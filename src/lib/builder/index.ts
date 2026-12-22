/* istanbul ignore file */
/**
 * builder/ — Flowchart construction library
 *
 * Fluent API for building StageNode trees and SerializedPipelineStructure.
 * Not standalone: `build()` attaches the runner's `makeRunnable` methods, and
 * the builder imports attempt/, budget/ and foottrace at runtime.
 */

// Classes
export { DeciderList, FlowChartBuilder, SelectorFnList } from './FlowChartBuilder.js';

// Factory & utilities
export { flowChart, flowChartSelector, specToStageNode } from './FlowChartBuilder.js';

// Types
export type {
  BranchChart,
  ExecOptions,
  FlowChart,
  FlowChartOptions,
  FlowChartSpec,
  ILogger,
  ParallelForEachConfig,
  RetryPolicy,
  ScopeProtectionMode,
  SerializedPipelineStructure,
  SimplifiedParallelSpec,
  StageFn,
  StageFunction,
  StageNode,
  StreamCallback,
  StreamHandlers,
  StreamLifecycleHandler,
  StreamTokenHandler,
  SubflowMountOptions,
  SubflowRef,
  SubflowResolver,
} from './types.js';
export { ArrayMergeMode } from './types.js';

// ── L7 — Structural observer surface ────────────────────────────────────────
// `StructureRecorder` is the build-time twin of `FlowRecorder`. Together they
// cover both phases of chart life — see `StructureRecorder.ts` JSDoc for the
// architectural rationale (why two interfaces, not one phase-tagged event).
export type {
  StructureDeciderCompleteEvent,
  StructureEdgeAddedEvent,
  StructureEdgeKind,
  StructureLoopEdgeAddedEvent,
  StructureRecorder,
  StructureStageAddedEvent,
  StructureStageTaggedEvent,
  StructureSubflowMountedEvent,
} from './structure/StructureRecorder.js';
