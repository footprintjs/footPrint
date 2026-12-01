import type { CommitBundle, StoredRecordLimits } from 'foottrace';
import { readStoredRecord } from 'foottrace';

import { copyHistoryData, HistoryDataError, historyFailureReason } from '../capture/historyData.js';
import { type CaptureHistoryReceipt, CAPTURE_HISTORY_NOTE } from '../capture/historyTypes.js';
import type { NativeCaptureClosure } from '../capture/nativeClosure/format.js';
import type { NativeCaptureExtent } from '../capture/nativeExtent/format.js';
import { ownData } from '../capture/noteShape.js';
import type { EngineReadSources, NativeCaptureObservation } from '../capture/readSources.js';
import type { StageSnapshot } from '../memory/frameTypes.js';
import type { RecorderSnapshot } from './ExecutionRuntime.js';
import {
  type StoredCaptureProjection,
  admitStoredCapture,
  storedCaptureGap,
  storedCaptureHistory,
} from './storedCaptureAdmission.js';

/** Engine history whose storage evidence matched. Channels and native limitations retain their original meanings. */
export interface StoredCaptureHistory {
  readonly runId: string;
  readonly capture: NativeCaptureObservation;
  /** Exact persisted native work observation; storage cannot make an unverified extent closed. */
  readonly captureExtent?: NativeCaptureExtent;
  /** Descriptor for this exact immutable saved native prefix; never authority over a live snapshot. */
  readonly closure?: NativeCaptureClosure;
  /** Original memory observation covered by this history receipt, never storage authority by itself. */
  readonly readSources?: EngineReadSources;
  readonly executionTree: StageSnapshot;
  /**
   * Sorted literal paths of own undefined stageReads/stageWrites entries omitted by JSON.
   * Read alongside executionTree; this is not proof that the underlying state key never existed.
   * At most 4096 paths of 256 segments, within the evidence byte limit. No entries are truncated.
   */
  readonly absent?: readonly (readonly string[])[];
  readonly recorders?: readonly RecorderSnapshot[];
  readonly commitLog: readonly CommitBundle[];
  readonly initialState?: Record<string, unknown>;
  readonly receipt: CaptureHistoryReceipt;
}
/** @internal A fixed gap never carries evidence. */
export type StoredCaptureGap = { readonly status: 'unknown'; readonly reason: string; readonly history?: never };

export type StoredCaptureResult =
  | { readonly status: 'acknowledged'; readonly history: StoredCaptureHistory }
  | StoredCaptureGap;

type StoredCaptureOptions = { runId: string; limits?: StoredRecordLimits; maxBytes?: number };

function isCaptureHistoryEntry(entry: unknown): boolean {
  return ownData(entry, 'kind') === 'note' && ownData(entry, 'note') === CAPTURE_HISTORY_NOTE;
}

/** Only inert bounded data reaches the generic record reader. The outer iterable remains host-owned. */
function* inertEntries(entries: Iterable<unknown>, maxBytes: number): Iterable<unknown> {
  let remaining = maxBytes * 4;
  for (const entry of entries) {
    // The writer measures the evidence payload before the stored note wraps it.
    const captureHistoryDataAtRoot = isCaptureHistoryEntry(entry);
    const copied = copyHistoryData(entry, remaining, { captureHistoryDataAtRoot });
    if (captureHistoryDataAtRoot && !isCaptureHistoryEntry(copied)) throw new HistoryDataError('invalid-data');
    remaining -= new TextEncoder().encode(JSON.stringify(copied)).length;
    yield copied;
  }
}

/**
 * Read authorized stored entries using Foottrace's sequence/gap checks, then validate FootPrint's opaque metadata.
 * A receipt is a host-adapter assertion, not a signature. Callers still own storage authorization and trust.
 * Never performs causal analysis or upgrades partial native capture to complete.
 */
export function readStoredCapture(
  entries: Iterable<unknown>,
  options: StoredCaptureOptions,
): Promise<StoredCaptureResult> {
  return readCaptureEntries(entries, options, storedCaptureHistory);
}

/** @internal Run exactly one projection after the native metadata checks. */
export async function readCaptureEntries<T>(
  entries: Iterable<unknown>,
  options: StoredCaptureOptions,
  project: StoredCaptureProjection<T>,
): Promise<T | StoredCaptureGap> {
  try {
    const maxBytes = options.maxBytes ?? 1024 * 1024;
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 8 * 1024 * 1024)
      return storedCaptureGap('reader-limit');
    const stored = readStoredRecord(inertEntries(entries, maxBytes), options.limits);
    const log = stored.root(options.runId);
    if (!log) return storedCaptureGap('root-missing');
    if (!log.complete || log.gaps.length || stored.unread.length) return storedCaptureGap('history-incomplete');
    return await admitStoredCapture(log, options.runId, maxBytes, project);
  } catch (error) {
    return storedCaptureGap(historyFailureReason(error, 'history'));
  }
}
