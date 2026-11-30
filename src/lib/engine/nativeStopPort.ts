import type { RunFrame } from '../memory/RunFrame.js';
import type { StageContext } from '../memory/StageContext.js';
import type { BreakFlag } from './handlers/types.js';

export type StopCallback = (reason?: string) => void;

interface NativeStopPort {
  owner(run: object, leg: object, open: (registering?: boolean) => boolean): void;
  begin(frame: RunFrame, root: object, signal: AbortSignal | undefined, sources: readonly AbortSignal[]): void;
  complete(frame: RunFrame | undefined): void;
  bind(callback: StopCallback, flag: BreakFlag): void;
  stage(frame: RunFrame, node: object): void;
  child(frame: RunFrame | undefined, source: object | undefined, nativeRoot: object): void;
  top(frame: RunFrame | undefined, flag: BreakFlag): void;
  attempt(
    frame: RunFrame,
    stage: object,
    execute: object,
    context: StageContext,
    ordinal: number,
    callback: StopCallback,
  ): StopCallback | undefined;
  commit(frame: RunFrame, context: StageContext): void;
  propagate(parent: RunFrame | undefined, child: RunFrame | undefined, outer: BreakFlag): (() => void) | undefined;
}

export let nativeStopPort: NativeStopPort | undefined;

export function installNativeStopPort(port: NativeStopPort): void {
  nativeStopPort = port;
}
