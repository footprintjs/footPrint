import type { FlowChart } from '../builder/types.js';
import { type ILogger, defaultLogger } from '../engine/types.js';
import type { RunFrame } from '../memory/RunFrame.js';
import {
  type InlineRecipientFrame,
  bindInlineRecipientFrame,
  inlineRecipientLeg,
  unavailableInlineRecipients,
} from '../recorder/inlineRecipientFrame.js';
import type { RunAdmission, RunLease } from './RunLease.js';
import type { OwnedRun, RunSetup } from './RunLifecycle.js';

/** Private wiring for the optional entry. Ordinary runs have no recipient binding. */
export interface InlineRecipientLeg extends InlineRecipientFrame {
  prepare(executor: object): void;
  validateEntry(chart: object): void;
}

export const rootInlineRecipients = new WeakMap<RunSetup, { run: OwnedRun; leg: InlineRecipientLeg }>();
const pending = new WeakMap<object, InlineRecipientLeg>();
export function armInlineRecipientEntry(executor: object, leg: InlineRecipientLeg): () => void {
  pending.set(executor, leg);
  return () => pending.delete(executor);
}

export function bindInlineRecipientLeg(executor: object, frame: RunFrame): InlineRecipientLeg | undefined {
  const leg = pending.get(executor);
  if (leg) {
    pending.delete(executor);
    bindInlineRecipientFrame(frame, leg);
  }
  return leg;
}

export function validateInlineRecipientEntry(executor: object, chart: object): void {
  const leg = pending.get(executor);
  if (!leg) unavailableInlineRecipients();
  leg.validateEntry(chart);
}

export function acquireInlineRecipientEntry(
  executor: object,
  sealed: object | undefined,
  lease: RunLease,
): RunAdmission {
  if (sealed && !pending.has(executor)) unavailableInlineRecipients();
  return lease.acquire();
}

// An enrolled leg has no diagnostic logger recipient. Engine settlement and
// authorized observers still receive the failure through their existing paths.
const discardLog = () => undefined;
const protectedNativeLogger: ILogger = Object.freeze({
  info: discardLog,
  log: discardLog,
  debug: discardLog,
  error: discardLog,
  warn: discardLog,
});

export function nativeLegLogger(frame: RunFrame | undefined, chart: Pick<FlowChart, 'logger'>): ILogger {
  return inlineRecipientLeg(frame) ? protectedNativeLogger : chart.logger ?? defaultLogger;
}
