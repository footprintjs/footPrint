/**
 * child — the sub-flow's own side of a mount: a runtime of its own, opened and seeded, and closed when it ends.
 *
 * The child shares no state with its parent. What crosses is the seed on the way in and the merge-back on the way out.
 */
import type { LogAddress } from 'foottrace';

import { isCancelled } from '../../../attempt/deadline.js';
import type { ExplainCapture } from '../../../capture/explainCoverage.js';
import type { InputHandoff } from '../../../capture/subflowHandoff.js';
import { childLogAddress } from '../../../memory/logAddress.js';
import type { RunPolicy } from '../../../memory/runPolicy.js';
import type { PauseSignal } from '../../../pause/types.js';
import { type StageNode, copyStageNode } from '../../graph/StageNode.js';
import { nativeStopPort } from '../../nativeStopPort.js';
import type { IExecutionRuntime, SubflowTraverserFactory, SubflowTraverserHandle } from '../../types.js';
import { firstFrame } from '../resumedBranch.js';
import { recordBoundaryError } from '../stageError.js';
import { seedSubflowGlobalStore } from '../SubflowInputMapper.js';
import type { MountInput } from './input.js';
import type { Mount } from './mount.js';

export interface ChildRun {
  readonly runtime: IExecutionRuntime;
  /** The log of the chart that holds the mount, and its address. */
  readonly parentLog: IExecutionRuntime['executionHistory'];
  readonly parentAddress: LogAddress | undefined;
  /** Where the child's own log is addressed, when anything of this run asks. */
  readonly address: LogAddress | undefined;
  readonly inputHandoff: InputHandoff | undefined;
}

/** How the child's traversal ended. */
export interface ChildEnd<TOut = any, TScope = any> {
  readonly traverser: SubflowTraverserHandle<TOut, TScope> | undefined;
  readonly output: any;
  /** Boxed: a stage may throw ANY value, `null` and `undefined` included, and it must still fail the mount. */
  readonly failure: { readonly error: unknown } | undefined;
}

type RuntimeClass = new (
  name: string,
  id: string,
  defaultValues: undefined,
  initialState: undefined,
  policy: RunPolicy,
  record?: unknown,
  source?: {
    readonly runId: string;
    readonly address?: LogAddress;
    readonly unavailable?: 'child-source-ownership';
    readonly historyOmitted?: boolean;
    readonly explain?: ExplainCapture;
  },
) => IExecutionRuntime;

/** Open the child's runtime and commit its seed. */
export function openChild(mount: Mount, input: MountInput): ChildRun {
  const { deps, parent, policy, explanation, runtimeStageId } = mount;
  const parentRuntime = deps.executionRuntime;
  const parentLog = parentRuntime.executionHistory;
  const parentAddress = parentLog.address;
  // Identity follows the same native log address as storage, even for an in-memory child.
  // A missing native parent/mount identity cannot be replaced with a path/name guess.
  const address =
    policy.readSources || policy.captureOutputHandoff || mount.capture || explanation
      ? childLogAddress(parentAddress, runtimeStageId)
      : undefined;
  if (explanation && !address) explanation.boundary('missing-child');
  // The crash-safe record (10.1, P6): when the run writes to a sink, the mount's own log does too, at the
  // parent log's address plus this mount's runtimeStageId — opened here, its seed and every commit as they land,
  // closed at the mount's exit (or its pause, or its failure). Without a sink: undefined, the plain log.
  const record =
    runtimeStageId === undefined
      ? undefined
      : parentRuntime.recordFor?.(runtimeStageId, { subflowId: mount.subflowId });
  // The root context is the first stage the traversal runs: the resume's entry on a re-entry, the root otherwise.
  const first = mount.resume?.entry ?? mount.node;
  const runId = mount.traversal?.runId;
  // Dynamic construction (avoids circular import).
  const Runtime = parentRuntime.constructor as RuntimeClass;
  const runtime = new Runtime(
    first.name,
    first.id,
    undefined,
    undefined,
    policy,
    record,
    runId
      ? {
          runId,
          ...(address ? { address } : { unavailable: 'child-source-ownership' as const }),
          ...(mount.resume?.seed !== undefined && { historyOmitted: true }),
          ...(explanation && address && { explain: explanation }),
        }
      : undefined,
  );
  runtime.runFrame = mount.childFrame;

  const inputHandoff = seedChild(mount, input, runtime, first, address);
  if (mount.resume?.branch) runtime.rootStageContext = firstFrame(runtime, first, mount.resume.branch);
  // A subflow has frames of its own: the stop its mount runs under reaches them here.
  if (parent.stopSignal) runtime.rootStageContext.stopSignal = parent.stopSignal;
  return { runtime, parentLog, parentAddress, address, inputHandoff };
}

/**
 * Commit what the child starts from, as `history[0]` of its own log.
 *
 * A resume seeds from the state the child had when it paused, not from the mapper: the mapper's values would clobber
 * what the child wrote after its input (history, `pausedToolCallId`, …) with its view from the start.
 *
 * The seed is the MOUNT's act: its bundle carries the mount's stage, stageId and runtimeStageId (R13), and it retains
 * and commits under the run's policy like every other write (C-F5: under `writeProvenance: 'reads-prefix'` its rows
 * carry `readKeys: []`).
 */
function seedChild(
  mount: Mount,
  input: MountInput,
  runtime: IExecutionRuntime,
  first: StageNode,
  address: LogAddress | undefined,
): InputHandoff | undefined {
  const { explanation } = mount;
  const paused = mount.resume?.seed;
  const values = paused ?? input.values;
  if (Object.keys(values).length === 0) return undefined;
  let handoff: InputHandoff | undefined;
  try {
    seedSubflowGlobalStore(runtime, values, mount.parent);
    handoff = input.observed?.finish(address, runtime.lastHandoffCommit?.(), paused !== undefined);
  } catch (error) {
    // The mount's own log opened already: a seed that fails closes it, never leaves it looking crashed.
    if (explanation) runtime.finishChildExplanation?.('failed', false, error);
    runtime.closeRecord?.('failed');
    explanation?.mark('inputHandoff', 'capture-failed', 'failed');
    throw error;
  }
  // A new root context, so its buffer sees committed data. Named after the first node again: the seed's context carries
  // the mount's names (R13), which belong to the seed bundle only. `newRoot` gives it the same policy and mirror.
  runtime.rootStageContext = runtime.newRoot(first.name, first.id);
  if (input.observed && !handoff) explanation?.mark('inputHandoff', 'missing-evidence');
  explanation?.handoff('inputHandoff', handoff);
  return handoff;
}

type TraverserOptions<TOut, TScope> = Parameters<SubflowTraverserFactory<TOut, TScope>>[0];

/** What the child's traverser is built from. The factory shares the parent's maps and observers with it. */
export function childTraversal<TOut, TScope>(
  mount: Mount<TOut, TScope>,
  child: ChildRun,
  input: MountInput,
  own: { readonly definition?: TraverserOptions<TOut, TScope>['definition']; readonly eager?: unknown },
): TraverserOptions<TOut, TScope> {
  const { resume } = mount;
  // The root without `isSubflowRoot`, which would send it back here. Its `next` STAYS: that is the child's own join
  // stage (Parallel's Merge after a fan-out, ToT's Pruner). The step after the mount is the parent traverser's to run
  // (`parent.nextNode`) and is never on this node.
  const root = copyStageNode(mount.node);
  root.isSubflowRoot = false;
  nativeStopPort?.child(mount.childFrame, mount.definition?.root, root);
  return {
    // The REAL graph: every id inside the child (loop targets, a re-visit of the paused stage) resolves against it,
    // re-entry or not.
    root,
    ...(own.definition && { definition: own.definition }),
    ...(own.eager !== undefined && { eager: own.eager as TraverserOptions<TOut, TScope>['eager'] }),
    // Where this traversal starts on a resume re-entry, visited once, and the sibling pauses it raises once that
    // entry's chain ends.
    ...(resume?.entry && { entry: resume.entry }),
    ...(resume?.pendingPauses && { pendingPauses: resume.pendingPauses }),
    ...(resume?.branchTables && { branchTables: resume.branchTables }),
    ...(resume?.branch && { branch: resume.branch }),
    executionRuntime: child.runtime,
    readOnlyContext: input.values,
    subflowId: mount.subflowId,
    // RFC-003 D1: the root stage's `parentRuntimeStageId`, so ancestor chains cross the mount.
    parentMountRuntimeStageId: mount.runtimeStageId,
  };
}

/**
 * The child paused. That is control flow, not an error: nothing is logged and no result is recorded.
 *
 * The child's state goes onto the signal, under the same path-prefixed `subflowId` that `subflowPath` uses. This is the
 * only chance: once the signal goes on up, the runtime is gone, and a resume seeds a new one from this capture. The
 * STATE only, read straight off the store. A snapshot would also build the execution tree and copy the commit log, work
 * proportional to how long the child ran, and the lean checkpoint carries neither (`runner/checkpoint.ts`).
 */
export function pauseChild(mount: Mount, { runtime }: ChildRun, signal: PauseSignal): void {
  signal.captureSubflowScope(mount.subflowId, runtime.globalStore.getState());
  signal.prependSubflow(mount.subflowId);
  if (mount.explanation) runtime.finishChildExplanation?.('paused');
  runtime.closeRecord?.('paused');
  mount.explanation?.boundary('missing-child');
}

/** A step of the child failed: keep it on the mount's frame, and tell the logger. */
export function recordChildFailure(mount: Mount, child: ChildRun, error: unknown): void {
  const retained = recordBoundaryError(mount.parent, error, 'subflowError', child.runtime);
  mount.deps.logger.error(`Error in subflow (${mount.subflowId}):`, { error: retained });
}

/** The child's own log ends here: before the merge-back, which commits on the PARENT's log. */
export function closeChild(mount: Mount, { runtime }: ChildRun, { traverser, failure }: ChildEnd): void {
  const { explanation, signal } = mount;
  if (explanation) {
    const cancelled = failure && isCancelled(signal) && failure.error === signal?.reason;
    runtime.finishChildExplanation?.(
      cancelled ? 'cancelled' : failure ? 'failed' : 'completed',
      traverser?.getBreakState().shouldBreak,
      failure?.error,
    );
  }
  runtime.closeRecord?.(failure ? 'failed' : 'ok');
}
