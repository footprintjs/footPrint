/**
 * FlowRecorderDispatcher — Fans out control flow events to N attached FlowRecorders.
 *
 * Implements IControlFlowNarrative, the shape of `HandlerDeps.narrativeGenerator`
 * in the traverser.
 *
 * Every event goes through `recorder/hooks.ts · fire` (the one per-recorder loop): a failing
 * recorder is warned about in dev mode and never breaks execution — even when what it threw
 * cannot be turned into a string.
 *
 * When neither external nor captured component recorders exist, every method is a fast no-op.
 */
import type { AttemptRecord } from '../../attempt/types.js';
import type { DecisionEvidence, SelectionEvidence } from '../../decide/types.js';
import type { StructuredErrorInfo } from '../../errors/errorInfo.js';
import type { TerminalFailureContext } from '../../errors/terminalFailure.js';
import type { RunFrame } from '../../memory/RunFrame.js';
import { componentRecorders, hasComponentRecorders } from '../../recorder/ComponentRunControl.js';
import type { DecisionFallback } from '../../recorder/decisionFallback.js';
import { type FlowHookName, type HookPayload, fire, warnInDevMode } from '../../recorder/hooks.js';
import type { NarrativeFlowRecorder } from './NarrativeFlowRecorder.js';
import type {
  FlowAttemptEvent,
  FlowBreakEvent,
  FlowRecorder,
  FlowRunFailedEvent,
  FlowStageEvent,
  FlowStageRetryEvent,
  FlowThrottledEvent,
  IControlFlowNarrative,
  StageType,
  TraversalContext,
} from './types.js';

/** The flow channel's isolation: a throwing recorder is warned about in dev mode, then skipped. */
const FLOW_FAILURE = warnInDevMode('FlowRecorderDispatcher');

export class FlowRecorderDispatcher implements IControlFlowNarrative {
  private backend: { recorders: FlowRecorder[] } = { recorders: [] };
  #producer: RunFrame | undefined;
  private get recorders(): FlowRecorder[] {
    return this.backend.recorders;
  }

  private set recorders(value: FlowRecorder[]) {
    this.backend.recorders = value;
  }

  /** Bind one immutable producer view; children rebind the SAME backend. */
  bindProducer(frame: RunFrame | undefined): FlowRecorderDispatcher {
    const view = new FlowRecorderDispatcher();
    view.backend = this.backend;
    view.#producer = frame;
    return view;
  }

  #hasRecorders(): boolean {
    return this.recorders.length > 0 || hasComponentRecorders(this.#producer);
  }

  #dispatch<K extends FlowHookName>(hook: K, event: HookPayload<K>): void {
    fire(componentRecorders(this.#producer, this.recorders), hook, event, FLOW_FAILURE);
  }

  /** Attach a FlowRecorder. Duplicate IDs are allowed (same as scope ScopeRecorder). */
  attach(recorder: FlowRecorder): void {
    this.recorders.push(recorder);
  }

  /** Detach all FlowRecorders with the given ID. */
  detach(id: string): void {
    this.recorders = this.recorders.filter((r) => r.id !== id);
  }

  /** Returns a defensive copy of attached recorders. */
  getScopeRecorders(): FlowRecorder[] {
    return [...this.recorders];
  }

  /** Find a recorder by ID. Useful for retrieving built-in recorders like NarrativeFlowRecorder. */
  getRecorderById<T extends FlowRecorder = FlowRecorder>(id: string): T | undefined {
    return this.recorders.find((r) => r.id === id) as T | undefined;
  }

  // ── IControlFlowNarrative implementation ──────────────────────────────────

  onStageExecuted(
    stageName: string,
    description: string | undefined,
    traversalContext: TraversalContext | undefined,
    stageType: StageType,
  ): void {
    if (!this.#hasRecorders()) return;
    const event: FlowStageEvent = { stageName, description, traversalContext, stageType };
    this.#dispatch('onStageExecuted', event);
  }

  onNext(fromStage: string, toStage: string, description?: string, traversalContext?: TraversalContext): void {
    if (!this.#hasRecorders()) return;
    const event = { from: fromStage, to: toStage, description, traversalContext };
    this.#dispatch('onNext', event);
  }

  onDecision(
    deciderName: string,
    chosenBranch: string,
    rationale?: string,
    deciderDescription?: string,
    traversalContext?: TraversalContext,
    evidence?: DecisionEvidence,
    fallback?: DecisionFallback,
  ): void {
    if (!this.#hasRecorders()) return;
    const event = {
      decider: deciderName,
      chosen: chosenBranch,
      rationale,
      description: deciderDescription,
      traversalContext,
      evidence,
      ...fallback,
    };
    this.#dispatch('onDecision', event);
  }

  onFork(parentStage: string, childNames: string[], traversalContext?: TraversalContext): void {
    if (!this.#hasRecorders()) return;
    const event = { parent: parentStage, children: childNames, traversalContext };
    this.#dispatch('onFork', event);
  }

  onSelected(
    parentStage: string,
    selectedNames: string[],
    totalCount: number,
    traversalContext?: TraversalContext,
    evidence?: SelectionEvidence,
  ): void {
    if (!this.#hasRecorders()) return;
    const event = { parent: parentStage, selected: selectedNames, total: totalCount, traversalContext, evidence };
    this.#dispatch('onSelected', event);
  }

  onSubflowEntry(
    subflowName: string,
    subflowId?: string,
    description?: string,
    traversalContext?: TraversalContext,
    mappedInput?: Record<string, unknown>,
  ): void {
    if (!this.#hasRecorders()) return;
    const event = { name: subflowName, subflowId, description, traversalContext, mappedInput };
    this.#dispatch('onSubflowEntry', event);
  }

  onSubflowExit(
    subflowName: string,
    subflowId?: string,
    traversalContext?: TraversalContext,
    outputState?: Record<string, unknown>,
  ): void {
    if (!this.#hasRecorders()) return;
    const event = { name: subflowName, subflowId, traversalContext, outputState };
    this.#dispatch('onSubflowExit', event);
  }

  onSubflowRegistered(subflowId: string, name: string, description?: string, specStructure?: unknown): void {
    if (!this.#hasRecorders()) return;
    const event = { subflowId, name, description, specStructure };
    this.#dispatch('onSubflowRegistered', event);
  }

  onLoop(targetStage: string, iteration: number, description?: string, traversalContext?: TraversalContext): void {
    if (!this.#hasRecorders()) return;
    const event = { target: targetStage, iteration, description, traversalContext };
    this.#dispatch('onLoop', event);
  }

  onBreak(
    stageName: string,
    traversalContext?: TraversalContext,
    reason?: string,
    propagatedFromSubflow?: string,
  ): void {
    if (!this.#hasRecorders()) return;
    const event: FlowBreakEvent = {
      stageName,
      ...(traversalContext && { traversalContext }),
      ...(reason !== undefined && { reason }),
      ...(propagatedFromSubflow !== undefined && { propagatedFromSubflow }),
    };
    this.#dispatch('onBreak', event);
  }

  onError(
    stageName: string,
    errorMessage: string,
    structuredError: StructuredErrorInfo,
    traversalContext?: TraversalContext,
    caughtInto?: string,
  ): void {
    if (!this.#hasRecorders()) return;
    const event = {
      stageName,
      message: errorMessage,
      structuredError,
      ...(caughtInto !== undefined && { caughtInto }),
      traversalContext,
      channel: 'flow' as const,
    };
    this.#dispatch('onError', event);
  }

  onAttempt(
    stageName: string,
    stageId: string,
    record: AttemptRecord,
    structuredError: StructuredErrorInfo | undefined,
    traversalContext?: TraversalContext,
  ): void {
    if (!this.#hasRecorders()) return;
    const event: FlowAttemptEvent = {
      stageName,
      stageId,
      record,
      ...(structuredError !== undefined && { structuredError }),
      traversalContext,
      channel: 'flow' as const,
    };
    this.#dispatch('onAttempt', event);
  }

  onStageRetry(
    stageName: string,
    stageId: string,
    attempt: number,
    maxAttempts: number,
    delayMs: number,
    structuredError: StructuredErrorInfo,
    traversalContext?: TraversalContext,
  ): void {
    if (!this.#hasRecorders()) return;
    const event: FlowStageRetryEvent = {
      stageName,
      stageId,
      attempt,
      maxAttempts,
      delayMs,
      message: structuredError.message,
      structuredError,
      traversalContext,
      channel: 'flow' as const,
    };
    this.#dispatch('onStageRetry', event);
  }

  onThrottled(
    stageName: string,
    stageId: string,
    structuredError: StructuredErrorInfo,
    traversalContext?: TraversalContext,
  ): void {
    if (!this.#hasRecorders()) return;
    const event: FlowThrottledEvent = {
      stageName,
      stageId,
      message: structuredError.message,
      structuredError,
      traversalContext,
      channel: 'flow' as const,
    };
    this.#dispatch('onThrottled', event);
  }

  onPause(
    stageName: string,
    stageId: string,
    pauseData: unknown,
    subflowPath: readonly string[],
    traversalContext?: TraversalContext,
  ): void {
    if (!this.#hasRecorders()) return;
    const event = { stageName, stageId, pauseData, subflowPath, traversalContext, channel: 'flow' as const };
    this.#dispatch('onPause', event);
  }

  onResume(stageName: string, stageId: string, hasInput: boolean, traversalContext?: TraversalContext): void {
    if (!this.#hasRecorders()) return;
    const event = { stageName, stageId, hasInput, traversalContext, channel: 'flow' as const };
    this.#dispatch('onResume', event);
  }

  onRunStart(input: unknown, traversalContext?: TraversalContext): void {
    if (!this.#hasRecorders()) return;
    const event = { payload: input, traversalContext };
    this.#dispatch('onRunStart', event);
  }

  onRunEnd(output: unknown, traversalContext?: TraversalContext): void {
    if (!this.#hasRecorders()) return;
    const event = { payload: output, traversalContext };
    this.#dispatch('onRunEnd', event);
  }

  onRunFailed(error: StructuredErrorInfo, traversalContext?: TraversalContext, failure?: TerminalFailureContext): void {
    if (!this.#hasRecorders()) return;
    const event: FlowRunFailedEvent = { structuredError: error, traversalContext };
    // Keep the new safe projection intact across recorder fan-out, without
    // changing the established mutability of the other event fields.
    if (failure) Object.defineProperty(event, 'failure', { value: failure, enumerable: true });
    this.#dispatch('onRunFailed', event);
  }

  /**
   * Returns sentences from an attached NarrativeFlowRecorder (looked up by ID).
   * Callers that need sentences should attach a NarrativeFlowRecorder with id 'narrative'
   * and retrieve it directly via getRecorderById() if they need typed access.
   */
  getSentences(): string[] {
    const narrative = this.getRecorderById<NarrativeFlowRecorder>('narrative');
    return narrative?.getSentences() ?? [];
  }
}
