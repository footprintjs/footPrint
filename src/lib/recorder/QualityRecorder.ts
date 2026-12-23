/**
 * QualityRecorder — per-step quality scoring keyed by runtimeStageId.
 *
 * Collects quality scores during traversal (accumulate pattern).
 * After execution, use qualityTrace() to backtrack from any low-scoring step.
 *
 * Composes a `KeyedStore<QualityEntry>` for O(1) lookup and standard operations
 * (Convention 1 — one purpose per recorder):
 *   - **Translate**: `getByKey('call-llm#5')` — quality at this step
 *   - **Accumulate**: progressive quality up to slider position
 *   - **Aggregate**: overall pipeline quality score
 *
 * Attempts (10.1): a stage whose retry series GAVE UP (exhausted, declined,
 * no time left) or TIMED OUT is a quality drop at that stage — `drop:
 * 'attempts'`, with the series' `attempts` summary and a factor naming why.
 * A series that gave up never reached `onStageEnd` (the stage failed), so the
 * recorder scores it itself: `0`, the floor, with the keys its last attempt
 * read — which is what `qualityTrace()` walks to pair the drop with its
 * causal parents. A series that timed out and recovered keeps the scoring
 * function's score and gains the flag. Attempts reach a recorder on the FLOW
 * channel (`onAttempt`): attach with `attachCombinedRecorder` to see them —
 * `attachScopeRecorder` scores exactly as before.
 *
 * @example
 * ```typescript
 * const quality = new QualityRecorder((runtimeStageId, context) => {
 *   // Custom scoring function — return { score: 0.0–1.0, factors? }
 *   if (context.stageName.includes('llm')) return { score: 0.7, factors: ['llm stage'] };
 *   return { score: 1.0 };
 * });
 * executor.attachScopeRecorder(quality);
 * await executor.run();
 *
 * // Per-step score
 * quality.getByKey('call-llm#5');  // { score: 0.7, stageName: 'CallLLM', factors: [...] }
 *
 * // Overall quality
 * quality.getOverallScore();  // 0.85
 *
 * // Lowest-scoring step
 * quality.getLowest();  // { runtimeStageId: 'call-llm#5', entry: { score: 0.7, ... } }
 * ```
 */

import type { AttemptSummary } from '../attempt/types.js';
import type { FlowAttemptEvent } from '../engine/narrative/types.js';
import type { ReadEvent, ScopeRecorder, StageEvent, WriteEvent } from '../scope/types.js';
import { AttemptSeriesBook, gaveUp } from './attemptSeries.js';
import { KeyedStore } from './KeyedStore.js';
import type { RecorderOperation } from './RecorderOperation.js';

/** Per-step quality data stored by QualityRecorder. */
export interface QualityEntry {
  /** Human-readable stage name. */
  stageName: string;
  /** Stable stage identifier. */
  stageId: string;
  /** Quality score for this step (0.0 = worst, 1.0 = best). */
  score: number;
  /** What contributed to this score. */
  factors: string[];
  /** Keys read during this step (for backtracking). */
  keysRead: string[];
  /** Keys written during this step (for backtracking). */
  keysWritten: string[];
  /** Present when the step's retry series gave up or timed out — a quality drop by attempts (10.1). */
  drop?: 'attempts';
  /** With `drop`: the series at a glance. */
  attempts?: AttemptSummary;
}

/**
 * Scoring function called at the end of each stage.
 * Receives the runtimeStageId, stage event, and a summary of reads/writes.
 * Return a score (0.0–1.0) and optional factors explaining the score.
 */
export type QualityScoringFn = (
  runtimeStageId: string,
  context: {
    stageName: string;
    stageId: string;
    keysRead: string[];
    keysWritten: string[];
    duration?: number;
  },
) => { score: number; factors?: string[] };

/** One execution between its `onStageStart` and its `onStageEnd` (or the drop that scores it). */
interface InFlight {
  readonly stageId: string;
  readonly stageName: string;
  readonly keysRead: string[];
  readonly keysWritten: string[];
}

/** Options for QualityRecorder. */
export interface QualityRecorderOptions {
  /** ScopeRecorder ID. Defaults to auto-increment. */
  id?: string;
  /** Preferred UI operation. Defaults to 'accumulate' (progressive quality). */
  preferredOperation?: RecorderOperation;
}

/** Gives each step a score of your own. */
export class QualityRecorder implements ScopeRecorder {
  private static _counter = 0;

  readonly id: string;
  readonly preferredOperation: RecorderOperation;
  /** 1:1 per-step storage (Convention 1 — composed, not inherited). */
  private readonly store = new KeyedStore<QualityEntry>();
  private readonly scoringFn: QualityScoringFn;

  /**
   * Each execution in flight, by its OWN runtimeStageId (10.1) — every event owns its attribution, so parallel
   * siblings never score under each other's id or with each other's keys (until 10.0 one shared "current stage"
   * buffer did). A retried execution's entry restarts with each attempt: a series that gave up is scored with the
   * keys its last attempt touched. Released at the stage's end, or when a drop consumes it.
   */
  private readonly inFlight = new Map<string, InFlight>();
  /** Per-series tallies of the series that retried, gave up or timed out. */
  private readonly attemptBook = new AttemptSeriesBook();

  constructor(scoringFn: QualityScoringFn, options?: QualityRecorderOptions) {
    this.scoringFn = scoringFn;
    this.id = options?.id ?? `quality-${++QualityRecorder._counter}`;
    this.preferredOperation = options?.preferredOperation ?? 'accumulate';
  }

  onStageStart(event: StageEvent): void {
    this.inFlight.set(event.runtimeStageId, {
      stageId: event.stageId,
      stageName: event.stageName,
      keysRead: [],
      keysWritten: [],
    });
  }

  onRead(event: ReadEvent): void {
    if (event.key) this.inFlight.get(event.runtimeStageId)?.keysRead.push(event.key);
  }

  onWrite(event: WriteEvent): void {
    this.inFlight.get(event.runtimeStageId)?.keysWritten.push(event.key);
  }

  onStageEnd(event: StageEvent): void {
    const id = event.runtimeStageId;
    const step = this.inFlight.get(id) ?? {
      stageId: event.stageId,
      stageName: event.stageName,
      keysRead: [],
      keysWritten: [],
    };
    this.inFlight.delete(id);
    const { score, factors } = this.scoringFn(id, {
      stageName: step.stageName,
      stageId: step.stageId,
      keysRead: step.keysRead,
      keysWritten: step.keysWritten,
      duration: event.duration,
    });

    // Clamp to 0..1 as always (+Infinity is 1, -Infinity is 0). A NaN, or a missing score, survives the clamp as
    // NaN and would make every average over the run NaN: it counts as 0, the floor a drop also gets.
    const clamped = Math.max(0, Math.min(1, score));
    this.store.set(id, {
      stageName: step.stageName,
      stageId: step.stageId,
      score: Number.isNaN(clamped) ? 0 : clamped,
      factors: factors ?? [],
      keysRead: [...step.keysRead],
      keysWritten: [...step.keysWritten],
    });
  }

  /**
   * A series that ended after giving up or timing out is a drop at its stage. `onAttempt` for the last attempt
   * fires after that attempt's `onStageEnd` (when it returned), so a recovered series amends the scored entry; a
   * series that gave up has none, and is scored here.
   */
  onAttempt(event: FlowAttemptEvent): void {
    const { record } = event;
    const state = this.attemptBook.add(record);
    const summary = state?.summary;
    if (!summary || (summary.timeout === 0 && !gaveUp(record))) return;
    const factor = gaveUp(record)
      ? `attempts: gave up (${[record.reason, record.category].filter(Boolean).join(', ')}) after ${
          record.attempt
        } of ${record.of ?? record.attempt}`
      : `attempts: ${summary.timeout} of ${summary.count} timed out`;
    const scored = this.store.get(record.series);
    if (scored) {
      this.store.set(record.series, {
        ...scored,
        factors: [...scored.factors, factor],
        drop: 'attempts',
        attempts: summary,
      });
      return;
    }
    const step = this.inFlight.get(record.series);
    this.inFlight.delete(record.series);
    this.store.set(record.series, {
      stageName: event.stageName,
      stageId: event.stageId,
      score: 0,
      factors: [factor],
      keysRead: step ? [...step.keysRead] : [],
      keysWritten: step ? [...step.keysWritten] : [],
      drop: 'attempts',
      attempts: summary,
    });
  }

  // ── Per-step query API (delegates to the composed store) ───────────────

  /** Translate: quality entry for a specific runtimeStageId. */
  getByKey(runtimeStageId: string): QualityEntry | undefined {
    return this.store.get(runtimeStageId);
  }

  /** All per-step quality entries as a read-only Map (insertion-ordered). */
  getMap(): ReadonlyMap<string, QualityEntry> {
    return this.store.getMap();
  }

  /** All per-step quality entries (insertion-ordered). */
  values(): QualityEntry[] {
    return this.store.values();
  }

  /** Number of scored steps. */
  get size(): number {
    return this.store.size;
  }

  /** Aggregate: reduce ALL scored steps to a single value. */
  aggregate<R>(fn: (acc: R, entry: QualityEntry, key: string) => R, initial: R): R {
    return this.store.aggregate(fn, initial);
  }

  /** Accumulate: reduce scored steps up to a slider position. */
  accumulate<R>(fn: (acc: R, entry: QualityEntry, key: string) => R, initial: R, keys?: ReadonlySet<string>): R {
    return this.store.accumulate(fn, initial, keys);
  }

  /** Overall quality score — average of all step scores. */
  getOverallScore(): number {
    if (this.store.size === 0) return 1.0;
    const total = this.store.aggregate((sum, e) => sum + e.score, 0);
    return total / this.store.size;
  }

  /** Find the lowest-scoring step. */
  getLowest(): { runtimeStageId: string; entry: QualityEntry } | undefined {
    let lowest: { runtimeStageId: string; entry: QualityEntry } | undefined;
    for (const [key, entry] of this.store.getMap()) {
      if (!lowest || entry.score < lowest.entry.score) {
        lowest = { runtimeStageId: key, entry };
      }
    }
    return lowest;
  }

  /** Progressive quality score up to a slider position. */
  getScoreUpTo(visibleKeys: ReadonlySet<string>): number {
    let count = 0;
    const total = this.store.accumulate(
      (sum, e) => {
        count++;
        return sum + e.score;
      },
      0,
      visibleKeys,
    );
    return count === 0 ? 1.0 : total / count;
  }

  toSnapshot() {
    const steps: Record<string, unknown> = {};
    for (const [key, value] of this.store.getMap()) {
      steps[key] = value;
    }
    return {
      name: 'Quality',
      description: 'Quality scores per execution step with backtracking support',
      preferredOperation: this.preferredOperation,
      data: {
        numericField: 'score',
        overallScore: this.getOverallScore(),
        lowestStep: this.getLowest()?.runtimeStageId,
        steps,
      },
    };
  }

  clear(): void {
    this.store.clear();
    this.inFlight.clear();
    this.attemptBook.clear();
  }
}
