import type { CommitBundle, StoredLog } from 'foottrace';

import { validateAbsentEntries } from '../capture/absentEntries.js';
import { copyHistoryData, historyDigest, historyEvidence } from '../capture/historyData.js';
import { historyNote } from '../capture/historyNote.js';
import { copyHistoryReceipt, copyHistoryTarget } from '../capture/historyTarget.js';
import type { CaptureHistoryReceipt, CaptureHistoryTarget } from '../capture/historyTypes.js';
import { CAPTURE_HISTORY_NOTE, CAPTURE_RECEIPT_NOTE } from '../capture/historyTypes.js';
import { validateClosureEvidence } from '../capture/nativeClosure/evidence.js';
import { type NativeCaptureClosure, copyCaptureClosure } from '../capture/nativeClosure/format.js';
import { type NativeCaptureExtent, copyNativeCaptureExtent } from '../capture/nativeExtent/format.js';
import { ownData } from '../capture/noteShape.js';
import type { EngineReadSources, NativeCaptureObservation } from '../capture/readSources.js';
import { storedReadSources } from '../capture/storedReadSources.js';
import type { StageSnapshot } from '../memory/frameTypes.js';
import type { RecorderSnapshot } from './ExecutionRuntime.js';
import type { StoredCaptureGap, StoredCaptureResult } from './readStoredCapture.js';

/** @internal Keep the same fixed gap across preparation and projections. */
export function storedCaptureGap(reason: string): StoredCaptureGap {
  return { status: 'unknown', reason };
}

type Pair = {
  payload: Record<string, unknown>;
  target: CaptureHistoryTarget;
  receipt: CaptureHistoryReceipt;
  basis: { commitLog: readonly CommitBundle[]; initialState?: Record<string, unknown> };
};

/** One exact pair only; nothing here interprets commits, causal links or business values. */
function capturePair(log: StoredLog, runId: string, maxBytes: number): Pair | string {
  const evidence = log.notes.filter((n) => n.kind === CAPTURE_HISTORY_NOTE);
  const receipts = log.notes.filter((n) => n.kind === CAPTURE_RECEIPT_NOTE);
  if (!receipts.length) return 'receipt-missing';
  if (evidence.length !== 1 || receipts.length !== 1) return 'history-ambiguous';
  const payload = copyHistoryData(evidence[0]!.data, maxBytes) as Record<string, unknown>;
  const target = copyHistoryTarget(payload.target);
  if (
    !target ||
    target.runId !== runId ||
    target.logAddress.logRunId !== runId ||
    target.commits.from !== 0 ||
    target.commits.to !== log.commitLog.length
  )
    return 'scope-mismatch';
  const receipt = copyHistoryReceipt(receipts[0]!.data, target);
  if (!receipt) return 'receipt-refused';
  const basis = copyHistoryData(
    { commitLog: log.commitLog, ...(log.initialState !== undefined && { initialState: log.initialState }) },
    maxBytes,
  ) as Pair['basis'];
  return { payload, target, receipt, basis };
}

function captureEnding(
  log: StoredLog,
  capture: NativeCaptureObservation,
  target: CaptureHistoryTarget,
): string | undefined {
  const expected =
    capture.boundary.status === 'completed' ? 'ok' : capture.boundary.status === 'paused' ? 'paused' : 'failed';
  if (expected !== log.outcome) return 'boundary-mismatch';
  let close = -1;
  let closes = 0;
  log.entries.forEach((e, index) => {
    if (e.kind === 'closed') {
      close = index;
      closes++;
    }
  });
  const observation = log.entries.findIndex((e) => e.kind === 'note' && e.note === CAPTURE_HISTORY_NOTE);
  const acknowledgement = log.entries.findIndex((e) => e.kind === 'note' && e.note === CAPTURE_RECEIPT_NOTE);
  if (close < 0 || observation <= close || acknowledgement <= observation) return 'sequence-mismatch';
  if (
    closes !== 1 ||
    ownData(log.meta.closed, 'runId') !== target.runId ||
    ownData(log.meta.opened, 'runId') !== target.runId
  )
    return 'boundary-mismatch';
  return undefined;
}

/** @internal Both projections require native recorder evidence when control was captured. */
export function captureRecorderRefusal(
  payload: Record<string, unknown>,
  capture: NativeCaptureObservation,
): string | undefined {
  if (
    capture.channels.control === 'captured' &&
    (!Array.isArray(payload.recorders) ||
      !payload.recorders.some((r) => r?.capture?.runId === capture.runId && r.capture.control === 'captured'))
  )
    return 'recorder-evidence-missing';
  return undefined;
}

/** @internal The projection runs only after the common storage and native metadata proof. */
export type StoredCaptureProjection<T> = (
  pair: Pair,
  capture: NativeCaptureObservation,
  captureExtent: NativeCaptureExtent | undefined,
  closure: NativeCaptureClosure | undefined,
  readSources: EngineReadSources | undefined,
) => T;

/** @internal Engine-metadata admission after Foottrace's generic record validation. */
export async function admitStoredCapture<T>(
  log: StoredLog,
  runId: string,
  maxBytes: number,
  project: StoredCaptureProjection<T>,
): Promise<T | StoredCaptureGap> {
  const pair = capturePair(log, runId, maxBytes);
  if (typeof pair === 'string') return storedCaptureGap(pair);
  const { payload, target, basis } = pair;
  const body = historyEvidence(payload);
  if ((await historyDigest({ evidence: body, record: basis })) !== target.digest)
    return storedCaptureGap('evidence-mismatch');
  if (!validateAbsentEntries(payload)) return storedCaptureGap('absent-evidence-refused');
  const capture = historyNote(payload.capture, target);
  if (!capture || capture.limitations.includes('resumed-segment')) return storedCaptureGap('capture-refused');
  const captureExtent = Object.hasOwn(payload, 'captureExtent')
    ? copyNativeCaptureExtent(payload.captureExtent, capture, true)
    : undefined;
  if (Object.hasOwn(payload, 'captureExtent') && !captureExtent) return storedCaptureGap('extent-evidence-refused');
  const closure =
    Object.hasOwn(payload, 'closure') && captureExtent
      ? copyCaptureClosure(payload.closure, capture, captureExtent)
      : undefined;
  if (
    Object.hasOwn(payload, 'closure') &&
    (!closure ||
      !captureExtent ||
      !validateClosureEvidence(closure, captureExtent, payload.executionTree, basis.commitLog))
  )
    return storedCaptureGap('closure-evidence-refused');
  const readSources =
    capture.version === 2
      ? storedReadSources(payload.readSources, capture, basis.commitLog, basis.initialState, payload.executionTree)
      : undefined;
  if (capture.version === 2 ? !readSources : Object.hasOwn(payload, 'readSources'))
    return storedCaptureGap('source-evidence-refused');
  const refusal = captureEnding(log, capture, target);
  return refusal ? storedCaptureGap(refusal) : project(pair, capture, captureExtent, closure, readSources);
}

/** @internal Ordinary callers retain the linked-tree result and refusal order. */
export const storedCaptureHistory: StoredCaptureProjection<StoredCaptureResult> = (
  { payload, target, receipt, basis },
  capture,
  captureExtent,
  closure,
  readSources,
) => {
  const tree = payload.executionTree;
  if (!tree || typeof tree !== 'object' || Array.isArray(tree)) return storedCaptureGap('evidence-missing');
  const refused = captureRecorderRefusal(payload, capture);
  if (refused) return storedCaptureGap(refused);
  return Object.freeze({
    status: 'acknowledged',
    history: Object.freeze({
      runId: target.runId,
      capture,
      ...(captureExtent && { captureExtent }),
      ...(closure && { closure }),
      ...(readSources && { readSources }),
      executionTree: tree as StageSnapshot,
      ...(payload.absent !== undefined ? { absent: payload.absent as readonly (readonly string[])[] } : {}),
      ...(payload.recorders !== undefined ? { recorders: payload.recorders as RecorderSnapshot[] } : {}),
      commitLog: basis.commitLog,
      ...(basis.initialState && { initialState: basis.initialState }),
      receipt,
    }),
  });
};
