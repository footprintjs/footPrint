import type { RecordFrame } from 'foottrace/write';

import type { MapperTaint } from './redaction.js';
import type { RunFrame } from './RunFrame.js';
import type { StageContext } from './StageContext.js';

export type MountStamp = Parameters<RecordFrame['commit']>[0];

export interface MapperPreparation {
  read(value: unknown): unknown;
  fallback(target: object, key: string | symbol, receiver: unknown): unknown;
  view(scope: object, keys: MapperOutputView['keys'], own: object, read: MapperOutputView['read']): void;
  observe(taint: MapperTaint | undefined): void;
  finish<T>(value: T, taint?: MapperTaint): T;
}

export interface MapperOutputView {
  keys(): (string | symbol)[];
  own: object;
  read(key: string): unknown;
}

interface MountedSettlement {
  readonly preparation: MapperPreparation;
  commit(): void;
  childSettled(child: { getBreakState(): { shouldBreak: boolean } } | undefined): boolean;
  settle(stopped: boolean): void;
}

interface MountNode {
  subflowMountOptions?: { outputMapper?: object };
}

interface NativeMountPort {
  open(
    node: MountNode,
    context: StageContext,
    frame: RunFrame | undefined,
    signal: AbortSignal | undefined,
  ): MountedSettlement | undefined;
  writer(context: StageContext, record: RecordFrame): Pick<RecordFrame, 'commit'> | undefined;
  admit(node: MountNode, context: StageContext, signal: AbortSignal | undefined): void;
}

// Only the internal opt-in registers a port. The engine supplies the native frames and the real writer call.
export let nativeMountPort: NativeMountPort | undefined;

export function installNativeMountPort(port: NativeMountPort): void {
  nativeMountPort = port;
}
