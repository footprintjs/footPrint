/**
 * Recorder factories.
 *
 * Prefer these factory functions over constructing recorder classes directly.
 * Each factory returns the recorder instance enriched with short convenience methods.
 *
 * ```ts
 * import { narrative, metrics, debug, manifest } from 'footprintjs/recorders';
 *
 * const result = await chart
 *   .recorder(narrative())
 *   .recorder(metrics())
 *   .run();
 * ```
 *
 * @module footprintjs/recorders
 */
/**
 * footprintjs/recorders -- Factory functions for built-in recorders.
 *
 * Import: import { narrative, metrics, debug, manifest } from 'footprintjs/recorders';
 *
 * Each factory returns the raw recorder instance with added short convenience methods.
 * Pass directly to chart.recorder(). No wrapping, no proxying -- just the class + shortcuts.
 */

import type { CombinedNarrativeRecorderOptions } from './lib/engine/narrative/CombinedNarrativeRecorder.js';
import { CombinedNarrativeRecorder } from './lib/engine/narrative/CombinedNarrativeRecorder.js';
import type {
  AttemptRenderContext,
  BreakRenderContext,
  DecisionRenderContext,
  EmitRenderContext,
  ErrorRenderContext,
  ForkRenderContext,
  LoopRenderContext,
  NarrativeFormatter,
  OpRenderContext,
  SelectedRenderContext,
  StageRenderContext,
  SubflowRenderContext,
} from './lib/engine/narrative/narrativeTypes.js';
import { AdaptiveNarrativeFlowRecorder } from './lib/engine/narrative/recorders/AdaptiveNarrativeFlowRecorder.js';
import type { ManifestEntry } from './lib/engine/narrative/recorders/ManifestFlowRecorder.js';
import { ManifestFlowRecorder } from './lib/engine/narrative/recorders/ManifestFlowRecorder.js';
import { MilestoneNarrativeFlowRecorder } from './lib/engine/narrative/recorders/MilestoneNarrativeFlowRecorder.js';
import { WindowedNarrativeFlowRecorder } from './lib/engine/narrative/recorders/WindowedNarrativeFlowRecorder.js';
import type { EmitEvent, EmitRecorder } from './lib/recorder/EmitRecorder.js';
import type { DebugEntry, DebugRecorderOptions } from './lib/scope/recorders/DebugRecorder.js';
import { DebugRecorder } from './lib/scope/recorders/DebugRecorder.js';
import type { AggregatedMetrics, MetricRecorderOptions, StageMetrics } from './lib/scope/recorders/MetricRecorder.js';
import { MetricRecorder } from './lib/scope/recorders/MetricRecorder.js';

// ---- Narrative ----

/**
 * ScopeRecorder factory for combined flow+data narrative.
 *
 * The returned recorder is a `CombinedNarrativeRecorder` — attach it to a
 * chart/executor, then read structured entries via `.getEntries()` after
 * the run. For flat strings, call `.getEntries().map(e => e.text)` locally.
 * Each instance has its own generated ID; detach using `recorder.id`.
 * Its formatting options affect this instance, not the executor's own view.
 */
export type NarrativeInstance = CombinedNarrativeRecorder;

/** Tells the run as a story, for a person or an AI. */
export function narrative(options?: CombinedNarrativeRecorderOptions): NarrativeInstance {
  return new CombinedNarrativeRecorder(options);
}

// ---- Metrics ----

export type MetricsInstance = MetricRecorder & {
  reads(): number;
  writes(): number;
  commits(): number;
  stage(name: string): StageMetrics | undefined;
  all(): AggregatedMetrics;
};

/** Counts what each step does, and measures how long it takes. */
export function metrics(options?: MetricRecorderOptions): MetricsInstance {
  const rec = new MetricRecorder(options) as MetricsInstance;
  rec.reads = function (this: MetricRecorder) {
    return this.getMetrics().totalReads;
  };
  rec.writes = function (this: MetricRecorder) {
    return this.getMetrics().totalWrites;
  };
  rec.commits = function (this: MetricRecorder) {
    return this.getMetrics().totalCommits;
  };
  rec.stage = function (this: MetricRecorder, name: string) {
    return this.getStageMetrics(name);
  };
  rec.all = function (this: MetricRecorder) {
    return this.getMetrics();
  };
  return rec;
}

// ---- Debug ----

export type DebugInstance = DebugRecorder & {
  logs(): DebugEntry[];
};

/** Writes down each step, read, write, pause and retry with its time. */
export function debug(options?: DebugRecorderOptions): DebugInstance {
  const rec = new DebugRecorder(options) as DebugInstance;
  rec.logs = function (this: DebugRecorder) {
    return this.getEntries();
  };
  return rec;
}

// ---- Manifest ----

export type ManifestInstance = ManifestFlowRecorder & {
  entries(): ManifestEntry[];
};

/** Lists the inner flows of the run. */
export function manifest(): ManifestInstance {
  const rec = new ManifestFlowRecorder() as ManifestInstance;
  rec.entries = function (this: ManifestFlowRecorder) {
    return this.getManifest();
  };
  return rec;
}

// ---- Flow recorder strategies ----

/**
 * Tells a story of its own, for long loops. Of the lines "On pass 7" it has the first five, and then every tenth.
 * Read it with `getSentences()`.
 */
export function adaptive() {
  return new AdaptiveNarrativeFlowRecorder();
}
/**
 * Tells a story of its own, for long loops. Of the lines "On pass 7" it has the first one and every tenth. Read it
 * with `getSentences()`.
 */
export function milestone() {
  return new MilestoneNarrativeFlowRecorder();
}
/**
 * Tells a story of its own, for long loops. Of the lines "On pass 7" it has the first ones and the last two. Read it
 * with `getSentences()`.
 *
 * @param maxEntries - How many of the first ones to keep. Without it, that is 3.
 */
export function windowed(maxEntries?: number) {
  return new WindowedNarrativeFlowRecorder(maxEntries);
}

// ---- Re-exported types ----
export type {
  AttemptRenderContext,
  BreakRenderContext,
  CombinedNarrativeRecorderOptions,
  DecisionRenderContext,
  EmitEvent,
  EmitRecorder,
  EmitRenderContext,
  ErrorRenderContext,
  ForkRenderContext,
  LoopRenderContext,
  NarrativeFormatter,
  OpRenderContext,
  SelectedRenderContext,
  StageRenderContext,
  SubflowRenderContext,
};
export type { AggregatedMetrics, MetricRecorderOptions, StageMetrics };
export type {
  AttemptAggregate,
  AttemptDecisionRow,
  AttemptMetricRef,
  AttemptQuery,
  AttemptRecorderOptions,
  AttemptRow,
  AttemptRunRow,
  AttemptRunStats,
  AttemptStats,
  AttemptStorageStats,
  AttemptStore,
  PhysicalAttemptRow,
} from './lib/recorder/attemptMetricsTypes.js';
export { memoryStore } from './lib/recorder/AttemptRecorder.js';
export type { CompositeSnapshot } from './lib/recorder/index.js';
export { CompositeRecorder } from './lib/recorder/index.js';
import type { AttemptRecorderOptions } from './lib/recorder/attemptMetricsTypes.js';
import { AttemptRecorder } from './lib/recorder/AttemptRecorder.js';
/**
 * Keeps the tries: how each one ended, how long it took, and what came next. It keeps no messages and no values.
 *
 * Collect payload-free attempts during traversal; storage adapters are optional and provider-neutral.
 */
export function attempts(options?: AttemptRecorderOptions): AttemptRecorder {
  return new AttemptRecorder(options);
}
