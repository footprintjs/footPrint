import type { AttemptContext } from '../attempt/types.js';
import type { RunFrame } from '../memory/RunFrame.js';
import type { StageContext } from '../memory/StageContext.js';
import type { StageNode } from './graph/StageNode.js';

interface TerminalDispositionLeg {
  visit(node: StageNode): void;
  attempt(context: StageContext, scope: object, attempt: AttemptContext | undefined): void;
  commit(context: StageContext): void;
}

type OpenLeg = (
  frame: RunFrame,
  root: StageNode,
  signal: AbortSignal | undefined,
  sources: readonly AbortSignal[],
) => void;

// The optional entry installs requests. Native execution alone supplies the frame, scope and successful commit.
export const terminalRequests = new WeakMap<object, OpenLeg>();
export const terminalLegs = new WeakMap<object, TerminalDispositionLeg>();
export const nativeFrames = new WeakMap<object, RunFrame>();
/** A genuine constructor binds the executor to its actual chart and original public methods. */
type NativeChildMethods = readonly [run: object, resume: object, getCheckpoint: object];
export const nativeChildExecutors = new WeakMap<
  object,
  readonly [chart: object, methods: NativeChildMethods, args: object, observers: object]
>();
