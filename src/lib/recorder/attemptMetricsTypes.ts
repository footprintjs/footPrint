/** Payload-free P7 rows and public metric projections. Store adapters receive named facts, never errors or keys. */
import type { AttemptId } from 'foottrace';

import type { RetryLoopCall, RetryLoopDecision } from '../attempt/retryLoopTypes.js';
import type {
  AttemptCategory,
  AttemptEffect,
  AttemptKind,
  AttemptNext,
  AttemptOutcome,
  AttemptReason,
} from '../attempt/types.js';

/** How the recorded failure category was obtained. Older rows may lack this fact. */
export type AttemptFailureProvenance = 'declared' | 'classified' | 'unknown';

export interface AttemptMetricRef {
  readonly id: AttemptId;
  readonly series: string;
  readonly runId: string;
  readonly runtimeStageId: string;
  readonly attemptKind: AttemptKind;
  readonly retryLoop?: RetryLoopCall;
  readonly target: string;
  readonly traceId?: string;
  readonly startedAt: number;
  readonly durationMs: number;
  readonly outcome: AttemptOutcome;
  readonly category?: AttemptCategory;
  readonly provenance?: AttemptFailureProvenance;
  readonly next: AttemptNext;
  readonly reason: AttemptReason;
}
export interface PhysicalAttemptRow extends AttemptMetricRef {
  readonly kind: 'attempt';
  readonly attemptKind: AttemptKind;
  readonly attempt: number;
  readonly of?: number;
  readonly effect?: AttemptEffect;
  readonly retryLoop?: RetryLoopCall;
}
export interface AttemptDecisionRow extends RetryLoopDecision {
  readonly kind: 'decision';
  readonly runId: string;
  readonly target: string;
  readonly runtimeStageId: string;
  readonly attemptId: AttemptId;
  readonly startedAt: number;
}
export interface AttemptRunRow {
  readonly kind: 'run';
  readonly runId: string;
  readonly startedAt: number;
  readonly endedAt?: number;
  readonly outcome: 'running' | 'ok' | 'failed' | 'paused';
}
export type AttemptRow = PhysicalAttemptRow | AttemptDecisionRow | AttemptRunRow;
export interface AttemptQuery {
  readonly since?: number;
  readonly until?: number;
  readonly target?: string;
  readonly runId?: string;
}
export interface AttemptStore {
  append(rows: readonly AttemptRow[]): void | Promise<void>;
  read(query: AttemptQuery): Promise<readonly AttemptRow[]>;
  /** Optional known retention accounting; omitted evidence must not appear complete. */
  stats?(): { readonly omittedRows: number };
}
export interface AttemptStorageStats {
  readonly pending: number;
  readonly failed: number;
  readonly dropped: number;
  readonly omittedRows: number;
  readonly incomplete: boolean;
}
export interface AttemptStats {
  readonly target: string;
  readonly count: number;
  readonly byKind: Record<AttemptKind, number>;
  readonly byOutcome: Record<AttemptOutcome, number>;
  readonly byCategory: Record<AttemptCategory, number>;
  /** A breakdown for each category present in the result. */
  readonly byCategoryProvenance: Readonly<
    Partial<Record<AttemptCategory, Readonly<Record<AttemptFailureProvenance, number>>>>
  >;
  readonly retries: number;
  readonly seriesRetried: number;
  readonly gaveUp: number;
  readonly effectUnknown: number;
  readonly latencyMs: {
    readonly p50: number;
    readonly p90: number;
    readonly p95: number;
    readonly max: number;
    readonly mean: number;
  };
  /** Sum of attempt durations (work time), which can overlap or nest; not elapsed run time. */
  readonly budgetUsedMs: number;
  readonly exemplars: {
    readonly slowest: AttemptMetricRef[];
    readonly timeout: AttemptMetricRef[];
    readonly failed: AttemptMetricRef[];
    readonly unknown: AttemptMetricRef[];
    readonly gaveUp: AttemptMetricRef[];
  };
}
export interface AttemptRunStats {
  readonly runId: string;
  readonly attempts: number;
  readonly retries: number;
  readonly gaveUp: number;
  readonly budgetUsedMs: number;
  readonly budgetMs?: number;
  readonly exemplars: AttemptMetricRef[];
  readonly outcome: AttemptRunRow['outcome'] | 'incomplete';
}
export interface AttemptAggregate {
  readonly byTarget: Map<string, AttemptStats>;
  readonly byRun: Map<string, AttemptRunStats>;
  readonly storage: AttemptStorageStats;
}
export interface AttemptRecorderOptions {
  /** How many tries to name as examples of each number. Without it, that is 10. */
  readonly exemplars?: number;
  /** How many notes to keep: one for each try, run and decision. Without it, that is 10,000. */
  readonly maxRows?: number;
  /** How many calls to the store may be open at the same time. Without it, that is 8. */
  readonly maxPending?: number;
  /** How long a call to the store may take, in milliseconds. Without it, that is 1,000. */
  readonly storeTimeoutMs?: number;
  /** A database of your own for the tries. */
  readonly store?: AttemptStore;
}
