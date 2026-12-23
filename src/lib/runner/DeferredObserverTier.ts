/**
 * runner/DeferredObserverTier.ts — RFC-001 Blocks 6–9: the engine wiring of
 * the deferred-observer pipeline.
 *
 * Pattern:  Thin adapter between the executor's three observer channels and
 *           the PURE `observer-queue` module. The pure module stays
 *           engine-free (it imports nothing from the engine — the engine
 *           imports IT); this tier owns every engine-flavored concern:
 *             - the `isDevMode()`-gated, deduplicated `CaptureHooks.warn`
 *               binding (the dev-warn seam, RFC-001 §"Resolution");
 *             - routing `DeferredDispatcher.onError` into the existing
 *               recorder error channel (`onError` on sibling observers);
 *             - the capture TAPS — synthetic recorders placed on the
 *               existing inline dispatch lists so the three dispatch sites
 *               (`ScopeFacade._invokeHook`, `ScopeFacade.emitEvent`,
 *               `FlowRecorderDispatcher`) need NO per-site tier logic: a
 *               tap's hook body IS `dispatcher.capture(...)`, and because
 *               the tap sits in the same loop as inline recorders it sees
 *               exactly the post-redaction event object inline observers
 *               see — capture can never observe a pre-redaction value;
 *             - the terminal flush (Block 8) with honest stranding
 *               accounting, and the Block 9 stats surface.
 *
 * Role:     One instance per `FlowChartExecutor`, created LAZILY on the
 *           first deferred or worker attach (zero allocation when nobody
 *           opts in — mirrors the emit fast-path precedent). Holds the ONE
 *           `DeferredDispatcher` (one merged queue, total order across
 *           channels) plus the registry of deferred recorders.
 *
 * Delivery: a deferred recorder's hooks are invoked through the SAME
 * `invokeRecorderHook` helper the inline tier uses (RFC-001 §9 mitigation) —
 * one beat behind, with `envelope.payload` materialized per the capture
 * policy (`'clone'` default at this attach tier — full structural copy,
 * event-shape compatible with inline; explicit `'summary'` — bounded,
 * reference-free; `'ref'` — the live event object, dev-warned). The standalone
 * queue retains its `'summary'` default (`observer-queue/mergedQueue.ts · MergedQueue`).
 *
 * Channel filter: a registration remembers which channels would have
 * reached the recorder inline (scope-list recorders see `scope` + `emit`
 * envelopes; flow-list recorders see `flow` envelopes) and skips the rest —
 * same reach as the inline tier, one beat behind.
 */

import { stageIdOf } from 'foottrace';

import type { RunCorrelation } from '../attempt/types.js';
import { invokeRecorderHook } from '../capture/invokeHook.js';
import { isDevMode } from '../devMode.js';
import type { FlowRecorder } from '../engine/narrative/types.js';
import {
  type CaptureChannel,
  type CaptureEnvelope,
  type CapturePolicy,
  type DispatcherStats,
  type DrainResult,
  type OverflowPolicy,
  DeferredDispatcher,
} from '../observer-queue/index.js';
import { describeThrown, hooksOn, recorderFailureEvent } from '../recorder/hooks.js';
import { type WorkerBinding, workerBindings } from '../recorder/worker/binding.js';
import type { ScopeRecorder } from '../scope/types.js';

/** Delivery tier for an attached observer (RFC-001). */
export type ObserverDelivery = 'inline' | 'deferred';

/**
 * Options bag accepted by every `attach*Recorder` call.
 *
 * `delivery: 'deferred'` opts the recorder into the bounded capture queue
 * ("one beat behind"); absent / `'inline'` keeps the historical synchronous
 * call — byte-identical to the pre-RFC path. The workerRecorder factory
 * attaches a worker transport to the same deferred queue.
 *
 * The remaining fields configure the executor's ONE shared dispatcher and
 * are applied when the FIRST deferred attach creates it; later attaches
 * passing different values get a dev-mode warning and keep the original
 * configuration (one queue per executor — per-recorder queues would break
 * the total cross-channel order).
 */
export interface AttachRecorderOptions {
  /**
   * `'inline'` tells the recorder at once. `'deferred'` puts each event in a queue, so that a slow recorder does not
   * hold up the step. Without it, `'inline'`.
   *
   * `'deferred'` = capture → queue → next-checkpoint delivery. Default `'inline'`.
   */
  readonly delivery?: ObserverDelivery;
  /**
   * How an event is kept in the queue: as a copy, as a short summary, or as it is. Without it, as a copy.
   *
   * Payload materialization at capture time. Default `'clone'` — your
   * recorder's hooks receive the SAME event shape as inline delivery
   * (`structuredClone`d; `e.key`/`e.value`/`e.runtimeStageId` all work
   * unchanged), so `{ delivery: 'deferred' }` is a drop-in port.
   * `'summary'` — a bounded type/size/preview digest (`PayloadSummary`)
   * instead of the event shape: cheaper capture for telemetry-only
   * consumers that don't read domain fields. `'ref'` — pass-through by
   * reference; the caller asserts immutability (dev-mode warns).
   */
  readonly capture?: CapturePolicy;
  /** How many events may wait in the queue. Without it, that is 10,000. */
  readonly maxQueue?: number;
  /**
   * What to do when the queue is full. Without it, the oldest event is dropped.
   *
   * Overflow policy at `maxQueue` — default `'drop-oldest'`.
   */
  readonly overflow?: OverflowPolicy;
  /** For `overflow: 'sample'`: when the queue is full, take one of this many new events. Without it, that is 10. */
  readonly sampleEvery?: number;
  /**
   * How long the queue may work in one turn, in milliseconds. Without it, that is 2.
   *
   * Per-checkpoint flush budget, ms (A1) — default 2; `Infinity` = full drain.
   */
  readonly flushBudgetMs?: number;
}

/**
 * The Block 9 observability surface — `snapshot.observerStats`. The A4
 * dispatcher stats plus the terminal-flush stranding count from Block 8.
 * Present on `RuntimeSnapshot` only when a deferred observer was attached.
 */
export interface ObserverStats extends DispatcherStats {
  /**
   * Envelopes still queued when a terminal flush hit its runaway-cascade
   * round cap (Block 8). `0` in any sane run — a non-zero value means a
   * listener kept enqueueing work at end-of-run and delivery was cut off
   * (also dev-warned at the moment it happened). Never silent.
   */
  readonly terminalStranded: number;
}

/** Result shape of `executor.drainObservers()` — see `DrainResult`. */
export type ObserverDrainResult = DrainResult;

/** Well-known ids of the synthetic capture taps (internal, documented for debugging). */
export const DEFERRED_SCOPE_TAP_ID = '__deferred-scope-tap__';
export const DEFERRED_FLOW_TAP_ID = '__deferred-flow-tap__';

/** Channel reach of the scope-recorder list (scope events + emit events). */
const SCOPE_LIST_CHANNELS: readonly CaptureChannel[] = ['scope', 'emit'];
/** Channel reach of the flow-recorder list. */
const FLOW_LIST_CHANNELS: readonly CaptureChannel[] = ['flow'];

/** Dispatcher-level options snapshot, kept for conflict detection. */
interface AppliedDispatcherConfig {
  readonly capture?: CapturePolicy;
  readonly maxQueue?: number;
  readonly overflow?: OverflowPolicy;
  readonly sampleEvery?: number;
  readonly flushBudgetMs?: number;
}

interface DeferredRegistration {
  readonly worker?: WorkerBinding;
  readonly recorder: ScopeRecorder | FlowRecorder;
  /** Which envelope channels reach this recorder (inline-tier parity). */
  readonly channels: Set<CaptureChannel>;
}

export class DeferredObserverTier {
  readonly #dispatcher: DeferredDispatcher;
  readonly #registrations = new Map<string, DeferredRegistration>();
  readonly #appliedConfig: AppliedDispatcherConfig;
  /** Dedup memory for the dev-warn seam (one warning per unique message). */
  readonly #warnedMessages = new Set<string>();
  #terminalStranded = 0;

  constructor(options?: AttachRecorderOptions) {
    this.#appliedConfig = {
      // Attach-surface default is 'clone' (review CRITICAL-2): a recorder
      // ported with `{ delivery: 'deferred' }` keeps receiving the SAME
      // event shape as inline (e.key/e.value/e.runtimeStageId all intact).
      // The module-internal envelope default stays 'summary' for raw-
      // envelope consumers; 'summary' here is an explicit telemetry choice.
      capture: options?.capture ?? 'clone',
      maxQueue: options?.maxQueue,
      overflow: options?.overflow,
      sampleEvery: options?.sampleEvery,
      flushBudgetMs: options?.flushBudgetMs,
    };
    this.#dispatcher = new DeferredDispatcher({
      ...this.#appliedConfig,
      capturePolicy: this.#appliedConfig.capture,
      // The dev-warn seam (RFC-001 §"Resolution: the dev-warn seam"): the
      // pure module invokes `warn` on every 'ref' capture and every 'clone'
      // degradation; the tier binds it to the central isDevMode() flag and
      // dedupes by message so a hot loop cannot spam the console.
      hooks: { warn: (message) => this.#devWarnDeduped(message) },
      // Listener failures (sync throws AND async rejections) route into the
      // existing recorder error channel — see routeListenerError.
      onError: (error, ctx) => this.#routeListenerError(error, ctx.listenerId, ctx.envelope, ctx.phase),
    });
  }

  // ── Registry ─────────────────────────────────────────────────────────────

  /**
   * Register a recorder for deferred delivery on the scope-list channels
   * (`scope` + `emit`) and/or the flow channel. Idempotent by id — same id
   * replaces the recorder object; channel lists MERGE across calls (same as
   * the inline tier, where `attachScopeRecorder(x)` + `attachFlowRecorder(x)`
   * lands `x` on both lists). Later attaches passing dispatcher-level
   * options that differ from the first attach's configuration keep the
   * original config and dev-warn.
   */
  register(
    recorder: ScopeRecorder | FlowRecorder,
    lists: { scope?: boolean; flow?: boolean },
    options?: AttachRecorderOptions,
    worker?: WorkerBinding,
  ): void {
    const previous = this.#registrations.get(recorder.id);
    if (previous && previous.worker !== worker) throw new TypeError('Use a unique worker recorder id');
    worker?.validate(this.#appliedConfig, options);
    this.#warnOnConfigConflict(recorder.id, options);
    const channels = previous?.channels ?? new Set<CaptureChannel>();
    if (lists.scope) for (const c of SCOPE_LIST_CHANNELS) channels.add(c);
    if (lists.flow) for (const c of FLOW_LIST_CHANNELS) channels.add(c);
    this.#registrations.set(recorder.id, { recorder, channels, worker });
    this.#dispatcher.addListener(recorder.id, (envelope) => {
      const registration = this.#registrations.get(recorder.id);
      if (!registration || !registration.channels.has(envelope.channel)) return;
      if (worker) return worker.deliver(envelope);
      // SAME invoke helper as the inline tier (RFC-001 §9 mitigation) — a
      // returned Promise lands in the dispatcher's inflight set.
      return invokeRecorderHook(recorder, envelope.method, envelope.payload) as void | Promise<void>;
    });
  }

  /**
   * Remove the given channel lists from a registration (mirrors the inline
   * tier, where `detachScopeRecorder` / `detachFlowRecorder` each clear one
   * list). When no channels remain, the listener is fully removed.
   */
  removeFromLists(id: string, lists: { scope?: boolean; flow?: boolean }): void {
    const registration = this.#registrations.get(id);
    if (!registration) return;
    if (lists.scope) for (const c of SCOPE_LIST_CHANNELS) registration.channels.delete(c);
    if (lists.flow) for (const c of FLOW_LIST_CHANNELS) registration.channels.delete(c);
    if (registration.channels.size === 0) {
      this.#registrations.delete(id);
      this.#dispatcher.removeListener(id);
    }
  }

  /** True when `id` is registered for deferred delivery (any channel). */
  has(id: string): boolean {
    return this.#registrations.has(id);
  }

  /** Deferred recorders whose reach includes the scope list (scope+emit). */
  scopeListRecorders(): ScopeRecorder[] {
    return this.#byChannel('scope') as ScopeRecorder[];
  }

  /** Deferred recorders whose reach includes the flow channel. */
  flowListRecorders(): FlowRecorder[] {
    return this.#byChannel('flow') as FlowRecorder[];
  }

  /** Reset deferred recorders before a fresh run (same contract as inline). */
  clearRecorders(): void {
    for (const { recorder } of this.#registrations.values()) {
      (recorder as { clear?: () => void }).clear?.();
    }
  }

  // ── Capture taps (Block 7) ───────────────────────────────────────────────

  /**
   * Build the synthetic scope-channel tap — a `ScopeRecorder` placed on the
   * normal scope-recorder list whose hooks capture into the queue. Built
   * fresh per traverser so it reflects the current registrations. Only
   * methods some deferred recorder actually implements are present (no
   * wasted captures). Returns `undefined` when nothing is registered for
   * the scope list.
   *
   * Redaction ordering: the tap is invoked from the SAME loops as inline
   * recorders (`_invokeHook` / `emitEvent`), which receive events AFTER the
   * redaction decision — so a captured payload can never contain a
   * pre-redaction value the inline tier would not have seen.
   */
  buildScopeTap(): ScopeRecorder | undefined {
    const recorders = this.scopeListRecorders();
    if (recorders.length === 0) return undefined;
    const tap: Record<string, unknown> = { id: DEFERRED_SCOPE_TAP_ID };
    // Derived from the hook registry: every hook of the scope channel and of the emit channel
    // (which rides the scope list) — a hook the registry gains is tapped with no edit here.
    for (const channel of ['scope', 'emit'] as const) {
      for (const method of hooksOn(channel)) {
        // A worker subscribes only to flow errors. An unused scope diagnostic
        // must not take a queue slot away from a requested event.
        const candidates = method === 'onError' ? recorders.filter((r) => !workerBindings.has(r)) : recorders;
        if (!this.#anyImplements(candidates, method)) continue;
        tap[method] = (event: unknown) => this.#captureScopeEvent(channel, method, event);
      }
    }
    return tap as unknown as ScopeRecorder;
  }

  /**
   * Build the synthetic flow-channel tap — a `FlowRecorder` appended to the
   * flow-recorders list handed to the traverser. Same contract as
   * {@link buildScopeTap}.
   */
  buildFlowTap(): FlowRecorder | undefined {
    const recorders = this.flowListRecorders();
    if (recorders.length === 0) return undefined;
    const tap: Record<string, unknown> = { id: DEFERRED_FLOW_TAP_ID };
    for (const method of hooksOn('flow')) {
      if (!this.#anyImplements(recorders, method)) continue;
      tap[method] = (event: unknown) => this.#captureFlowEvent(method, event);
    }
    return tap as unknown as FlowRecorder;
  }

  /**
   * Direct capture for executor-synthesized events that bypass the dispatch
   * sites (e.g. the synthetic `onResume` the executor fires on resume).
   */
  capture(channel: CaptureChannel, method: string, runtimeStageId: string, runId: string, payload: unknown): void {
    this.#dispatcher.capture({ channel, method, runtimeStageId, runId, payload });
  }

  // ── Terminal flush + drain (Block 8) ─────────────────────────────────────

  /**
   * Synchronously deliver everything still queued — called by the executor
   * at the OUTERMOST run boundary (resolve, reject, pause), BEFORE `run()`
   * returns / rethrows / the checkpoint becomes available. Inspects
   * `flushSync`'s `remaining` (reviewer N1): `flushSync` already loops
   * snapshot rounds up to its runaway-cascade cap, so a non-zero remainder
   * means a pathological self-enqueueing listener — counted in
   * `observerStats.terminalStranded` and dev-warned, never silent.
   */
  terminalFlush(): void {
    const { remaining } = this.#dispatcher.flushNow();
    if (remaining > 0) {
      this.#terminalStranded += remaining;
      if (isDevMode()) {
        // eslint-disable-next-line no-console
        console.warn(
          `[footprintjs] deferred observers: terminal flush hit the runaway-cascade cap with ${remaining} ` +
            'event(s) still queued — a listener kept enqueueing during the flush. The stranded count is ' +
            'surfaced on snapshot.observerStats.terminalStranded.',
        );
      }
    }
  }

  /**
   * Flush the backlog, then settle async listener continuations under a
   * deadline — the serverless / graceful-shutdown pattern (RFC-001 §11).
   */
  drain(opts?: { timeoutMs?: number }): Promise<ObserverDrainResult> {
    return this.#dispatcher.drain(opts);
  }

  // ── Stats (Block 9) ──────────────────────────────────────────────────────

  /** The `snapshot.observerStats` payload — A4 stats + Block 8 stranding. */
  getStats(): ObserverStats {
    return { ...this.#dispatcher.getStats(), terminalStranded: this.#terminalStranded };
  }

  // ── Internals ────────────────────────────────────────────────────────────

  #byChannel(channel: CaptureChannel): Array<ScopeRecorder | FlowRecorder> {
    const out: Array<ScopeRecorder | FlowRecorder> = [];
    for (const { recorder, channels } of this.#registrations.values()) {
      if (channels.has(channel)) out.push(recorder);
    }
    return out;
  }

  /** Normal property lookup — invocation parity with the inline tier. */
  #anyImplements(recorders: Array<ScopeRecorder | FlowRecorder>, method: string): boolean {
    return recorders.some((r) => typeof (r as unknown as Record<string, unknown>)[method] === 'function');
  }

  /** Scope/emit events carry their own ids (`runtimeStageId` + `pipelineId`). */
  #captureScopeEvent(channel: CaptureChannel, method: string, event: unknown): void {
    const e = event as { runtimeStageId?: string; pipelineId?: string } | undefined;
    this.#dispatcher.capture({
      channel,
      method,
      runtimeStageId: e?.runtimeStageId ?? '',
      runId: e?.pipelineId ?? '',
      payload: event,
    });
  }

  /** Flow events carry ids on `traversalContext` (absent on a few events). */
  #captureFlowEvent(method: string, event: unknown): void {
    const ctx = (event as { traversalContext?: { runtimeStageId?: string; runId?: string } } | undefined)
      ?.traversalContext;
    this.#dispatcher.capture({
      channel: 'flow',
      method,
      runtimeStageId: ctx?.runtimeStageId ?? '',
      runId: ctx?.runId ?? '',
      payload: event,
    });
  }

  /**
   * Route a deferred listener failure into the existing recorder error
   * channel: every registered scope observer — the failing one included, in
   * registration order — receives the scope-shaped `onError` event the inline
   * tier builds (`recorderFailureEvent`), and a throw from `onError` itself
   * is not routed again: the contract the inline tier honors when a recorder
   * throws mid-dispatch (9.39.0 — before, the failing listener was skipped,
   * so a CompositeRecorder's other children never heard a sibling's throw).
   * The error sink must never become an error source: sink throws are
   * swallowed (isolation is absolute).
   */
  #routeListenerError(error: unknown, listenerId: string, envelope: CaptureEnvelope, phase: 'sync' | 'async'): void {
    // Inline parity (9.39.0): the inline tier hands a recorder's throw to EVERY recorder on the
    // scope list — the thrower included, so a CompositeRecorder's other children hear it — and
    // drops a throw from `onError` itself. Same here, with the same event (`recorderFailureEvent`).
    if (envelope.method !== 'onError') this.#deliverListenerError(error, envelope);
    if (isDevMode()) {
      // eslint-disable-next-line no-console
      console.warn(
        `[footprintjs] deferred observer '${listenerId}' failed (${phase}) handling ` +
          `${envelope.channel}.${envelope.method} (seq ${envelope.seq}): ${describeThrown(error)}`,
      );
    }
  }

  /** Hand one listener failure to every scope observer as an `onError` — see {@link routeListenerError}. */
  #deliverListenerError(error: unknown, envelope: CaptureEnvelope): void {
    const errorEvent = recorderFailureEvent(
      {
        stageName: '',
        stageId: stageIdOf(envelope.runtimeStageId),
        runtimeStageId: envelope.runtimeStageId,
        pipelineId: envelope.runId,
        ...correlationOf(envelope.payload),
      },
      error,
      envelope.method,
    );
    for (const [, { recorder, channels }] of this.#registrations) {
      // Inline-tier parity (review CRITICAL-1): the synthesized event is
      // scope-typed, so it reaches ONLY recorders registered on the scope
      // lists — a flow-only recorder never receives scope-channel errors
      // inline and must not here either.
      if (!channels.has('scope')) continue;
      try {
        invokeRecorderHook(recorder, 'onError', errorEvent);
      } catch {
        // Swallow — same rule as DeferredDispatcher.safeOnError.
      }
    }
  }

  /** Dispatcher-level options are first-attach-wins; differing later values dev-warn. */
  #warnOnConfigConflict(recorderId: string, options?: AttachRecorderOptions): void {
    if (!options) return;
    const conflicts: string[] = [];
    for (const key of Object.keys(this.#appliedConfig) as Array<keyof AppliedDispatcherConfig>) {
      if (options[key] !== undefined && options[key] !== this.#appliedConfig[key]) conflicts.push(key);
    }
    if (conflicts.length > 0) {
      this.#devWarnDeduped(
        `[footprintjs] attach '${recorderId}': the executor's deferred-observer queue was already ` +
          `configured by the first deferred attach — ignoring differing option(s): ${conflicts.join(', ')}. ` +
          'One executor has ONE merged queue; configure it on the first deferred attach.',
      );
    }
  }

  /** `isDevMode()`-gated, deduplicated warner — the bound warn seam. */
  #devWarnDeduped(message: string): void {
    if (!isDevMode()) return;
    if (this.#warnedMessages.has(message)) return;
    this.#warnedMessages.add(message);
    // eslint-disable-next-line no-console
    console.warn(message);
  }
}

/**
 * The run's correlation the failed event carried, as captured — a scope or emit event's own `correlation`, a flow
 * event's on its `traversalContext` — spread into the synthesized `onError` (10.1). Empty when it carried none.
 */
function correlationOf(payload: unknown): { correlation?: RunCorrelation } {
  if (payload === null || typeof payload !== 'object') return {};
  const event = payload as { correlation?: unknown; traversalContext?: { correlation?: unknown } };
  const correlation = event.correlation ?? event.traversalContext?.correlation;
  return correlation !== null && typeof correlation === 'object' ? { correlation: correlation as RunCorrelation } : {};
}
