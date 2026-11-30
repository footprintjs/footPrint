/**
 * Addressed pause and resume for a separately executed child.
 * @module footprintjs/child-continuation
 */
export type {
  ChildContinuation,
  ChildContinuationBinding,
  ChildContinuationEntry,
  ChildContinuationInitial,
  ChildContinuationOutcome,
  ChildGate,
} from './lib/runner/childContinuation.js';
export { createChildContinuation } from './lib/runner/childContinuation.js';
export type {
  ChildContinuationWithTerminalDisposition,
  CommittedTerminalDisposition,
  RegisteredTerminalDisposition,
  TerminalDispositionProducer,
  TerminalDispositionRegistration,
} from './lib/runner/childTerminalDisposition.js';
export {
  createChildContinuationWithTerminalDisposition,
  declareTerminalDisposition,
  isTerminalDispositionRegistration,
} from './lib/runner/childTerminalDisposition.js';
export type {
  NativeInlineChildRecipients,
  NativeInlineChildSelection,
  NativeInlineRecipientOptions,
  NativeInlineRecipientOwner,
} from './lib/runner/nativeInlineRecipients.js';
export { createNativeInlineRecipientOwner } from './lib/runner/nativeInlineRecipients.js';
