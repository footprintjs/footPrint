import type { CaptureEnvelope } from '../../capture/envelope.js';
import type { HookName } from '../hooks.js';

/** A served event. The payload may be a summary, including when cloning failed. */
export type WorkerRecorderEvent = CaptureEnvelope & { readonly method: HookName };

/** The Node Worker / parentPort operations used here. Ownership stays with the caller. */
export interface RecorderWorkerPort {
  postMessage(message: unknown): void;
  on(event: string, listener: (value: unknown) => void): unknown;
  removeListener(event: string, listener: (value: unknown) => void): unknown;
}

/** Cumulative for this recorder, independent of when the executor is drained. */
export interface WorkerRecorderStats {
  readonly sent: number;
  /** Posted and awaiting a reply. */
  readonly pending: number;
  /** Accepted and held on the sending side until the worker has room. Not yet posted. */
  readonly waiting: number;
  readonly done: number;
  readonly failed: number;
  readonly refused: number;
  readonly closed: boolean;
}

export const EVENT = 'footprint:worker:event:1';
export const ACK = 'footprint:worker:ack:1';

export function isMessage(
  input: unknown,
  kind: string,
): input is { type: string; id: number; ok?: unknown; event?: unknown } {
  if (!input || typeof input !== 'object') return false;
  const message = input as Record<string, unknown>;
  return (
    Object.hasOwn(message, 'type') &&
    message.type === kind &&
    Object.hasOwn(message, 'id') &&
    typeof message.id === 'number' &&
    Number.isSafeInteger(message.id) &&
    message.id > 0
  );
}

export function requirePort(port: RecorderWorkerPort | null): asserts port is RecorderWorkerPort {
  if (
    !port ||
    typeof port.postMessage !== 'function' ||
    typeof port.on !== 'function' ||
    typeof port.removeListener !== 'function'
  ) {
    throw new TypeError('Supply a dedicated Node Worker or its parentPort');
  }
}
