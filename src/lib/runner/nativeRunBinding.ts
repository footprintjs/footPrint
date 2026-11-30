import type { StageNode } from '../engine/graph/StageNode.js';
import { nativeFrames, terminalRequests } from '../engine/terminalDispositionPort.js';
import { declaredRunComponentRoot } from '../memory/RunComponent.js';
import { type NativeLegOrigin, type RunBanks, RunFrame } from '../memory/RunFrame.js';
import { captureComponentControl, openComponentControl } from '../recorder/ComponentRunControl.js';
import type { FinalizationBook } from '../recorder/FinalizationBook.js';
import type { ArmedRun } from './deadline.js';
import { bindInlineRecipientLeg } from './inlineRecipientBinding.js';
import type { NativeLegSettlement } from './nativeLegSettlement.js';

interface NativeRunBinding {
  readonly legBanks: RunBanks;
  readonly runtimeBanks: RunBanks;
  readonly componentBanks: RunBanks;
  readonly finalizers: FinalizationBook;
  readonly onOrigin: (frame: RunFrame) => void;
  readonly onSealed?: () => void;
}

const bindings = new WeakMap<object, NativeRunBinding>();
const readyFrames = new WeakMap<object, RunFrame>();

/** Internal one-execution link to the sole native adapter, not an adapter registry. */
export function attachNativeRun(executor: object, binding: NativeRunBinding): () => void {
  if (bindings.has(executor)) throw new TypeError('Native executor already has an execution binding');
  bindings.set(executor, binding);
  return () => {
    if (bindings.get(executor) === binding) bindings.delete(executor);
  };
}

/** Called only at the native generated-origin boundary, before traversal callbacks. */
export function beginNativeRun(
  executor: object,
  origin: NativeLegOrigin,
  root: StageNode,
  terminal: NativeLegSettlement,
  armed: ArmedRun,
): void {
  const binding = bindings.get(executor);
  const componentRoot = declaredRunComponentRoot(root);
  const frame = RunFrame.open(origin, binding?.legBanks, binding?.runtimeBanks, binding?.componentBanks, componentRoot);
  nativeFrames.set(executor, frame);
  readyFrames.delete(executor);
  const inline = bindInlineRecipientLeg(executor, frame);
  captureComponentControl(frame, binding?.finalizers);
  terminal.frame = frame;
  terminalRequests.get(executor)?.(frame, root, armed.signal, armed.sources);
  binding?.onOrigin(frame);
  openComponentControl(frame);
  if (inline) binding?.onSealed?.();
}

/** Explicit executor relation for captured-view checks, never a process-current run. */
export function nativeRunFrame(executor: object): RunFrame | undefined {
  return nativeFrames.get(executor);
}

/** The traverser and sink now belong to this leg; reads before this cannot use an old heap. */
export function readyNativeRun(executor: object): void {
  const frame = nativeFrames.get(executor);
  if (frame) readyFrames.set(executor, frame);
}

export function nativeRunReady(executor: object, frame: RunFrame): boolean {
  return readyFrames.get(executor) === frame;
}
