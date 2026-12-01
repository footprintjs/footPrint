import { type StoredRecordLimits, buildRuntimeStageId, parseRuntimeStageId } from 'foottrace';

import type { CaptureHistoryReceipt } from '../capture/historyTypes.js';
import { ownData } from '../capture/noteShape.js';
import type { NativeCaptureObservation } from '../capture/readSources.js';
import { refuseReservedId } from '../ids/reservedIds.js';
import { type StoredCaptureGap, readCaptureEntries } from './readStoredCapture.js';
import { type StoredCaptureProjection, captureRecorderRefusal, storedCaptureGap } from './storedCaptureAdmission.js';

interface StoredStageSelection {
  readonly runId: string;
  readonly runtimeStageId: string;
  readonly capture: NativeCaptureObservation;
  readonly stageReads?: Readonly<Record<string, unknown>>;
  readonly stageWrites?: Readonly<Record<string, unknown>>;
  readonly receipt: CaptureHistoryReceipt;
}

type StoredStageResult = { readonly status: 'acknowledged'; readonly stage: StoredStageSelection } | StoredCaptureGap;

function isRecord(value: unknown): value is Record<string, unknown> {
  // Admission already copied the data and rejected non-plain objects.
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isRootOccurrence(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const id = parseRuntimeStageId(value);
  return (
    id.subflowPath === undefined &&
    id.stageId.length > 0 &&
    id.executionIndex >= 0 &&
    Number.isSafeInteger(id.executionIndex) &&
    refuseReservedId('stage id', id.stageId, 'stage') === undefined &&
    buildRuntimeStageId(id.stageId, id.executionIndex) === value
  );
}

/** @internal Select one occurrence from a plain historical v1 root list. */
export function readStoredCaptureStage(
  entries: Iterable<unknown>,
  options: { runId: string; runtimeStageId: string; limits?: StoredRecordLimits; maxBytes?: number },
): Promise<StoredStageResult> {
  const requested = options.runtimeStageId;
  const select: StoredCaptureProjection<StoredStageResult> = ({ payload, target, receipt }, capture) => {
    const tree = ownData(payload, 'executionTree');
    if (
      capture.version !== 1 ||
      capture.boundary.status !== 'completed' ||
      target.logAddress.drillPath.length ||
      !Array.isArray(tree) ||
      !tree.length ||
      Object.hasOwn(payload, 'captureExtent') ||
      Object.hasOwn(payload, 'closure')
    )
      return storedCaptureGap('evidence-missing');
    if (Object.hasOwn(payload, 'absent')) return storedCaptureGap('absent-evidence-refused');

    let selected: Pick<StoredStageSelection, 'stageReads' | 'stageWrites'> | undefined;
    let ambiguous = false;
    for (const stage of tree) {
      if (
        !isRecord(stage) ||
        !Object.hasOwn(stage, 'runtimeStageId') ||
        !isRootOccurrence(stage.runtimeStageId) ||
        Object.hasOwn(stage, 'branches') ||
        Object.hasOwn(stage, 'children') ||
        Object.hasOwn(stage, 'next') ||
        Object.hasOwn(stage, 'subflowId')
      )
        return storedCaptureGap('evidence-missing');
      const stageReads = ownData(stage, 'stageReads');
      const stageWrites = ownData(stage, 'stageWrites');
      if ((stageReads !== undefined && !isRecord(stageReads)) || (stageWrites !== undefined && !isRecord(stageWrites)))
        return storedCaptureGap('evidence-missing');
      if (stage.runtimeStageId === requested) {
        ambiguous ||= selected !== undefined;
        selected = {
          ...(stageReads !== undefined && { stageReads }),
          ...(stageWrites !== undefined && { stageWrites }),
        };
      }
    }
    const refused = captureRecorderRefusal({ recorders: ownData(payload, 'recorders') }, capture);
    if (refused) return storedCaptureGap(refused);
    if (ambiguous) return storedCaptureGap('ambiguous-occurrence');
    if (!selected) return storedCaptureGap('occurrence-missing');

    return Object.freeze({
      status: 'acknowledged',
      stage: Object.freeze({
        runId: target.runId,
        runtimeStageId: requested,
        capture,
        ...selected,
        receipt,
      }),
    });
  };
  return readCaptureEntries(entries, options, select);
}
