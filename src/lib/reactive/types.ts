/**
 * reactive/types -- Type definitions for the TypedScope<T> reactive proxy system.
 *
 * TypedScope<T> wraps a ReactiveTarget (ScopeFacade) in a Proxy that provides
 * typed property access. All scope infrastructure methods are $-prefixed to
 * avoid collisions with user state keys.
 *
 * Dependency: type-only imports from engine/ and scope/ (zero runtime cost).
 */

import type { AttemptContext, CallOptions, RetryPolicy } from '../attempt/types.js';
import type { FlowChart } from '../builder/types.js';
import type { DetachDriver, DetachHandle } from '../detach/types.js';
import type { ExecutionEnv } from '../engine/types.js';
import type { ScopeRecorder } from '../scope/types.js';

// -- ReactiveTarget ----------------------------------------------------------
// Minimum protocol required by TypedScope -- a curated subset of ScopeFacade's
// public API. Not a full mirror: excludes internal/redaction methods that are
// handled at the executor level (useRedactionPolicy, useSharedRedactedKeys, etc.)
// and infrastructure methods (getPipelineId, setGlobal, getGlobal, etc.).

export interface ReactiveTarget {
  // State access (tracked by recorders)
  getValue(key?: string): unknown;
  setValue(key: string, value: unknown, shouldRedact?: boolean, description?: string): void;
  updateValue(key: string, value: unknown, description?: string): void;
  deleteValue(key: string, description?: string): void;

  // Non-tracking state inspection (for proxy internals — no recorder dispatch)
  /** Returns all state keys without firing onRead. Used by ownKeys/has traps. */
  getStateKeys?(): string[];
  /** Check key existence without firing onRead. Used by has trap. */
  hasKey?(key: string): boolean;
  /** {@link hasKey} for the descriptor trap: a step of a listing, which hands the stage no value. Falls back to `hasKey`. */
  listsKey?(key: string): boolean;
  /**
   * Read state without firing onRead. Used by array proxy getCurrent() and,
   * since 9.22.0, by every nested / element / terminal proxy's LIVE read
   * (`liveView.ts`). A target without it falls back to the tracked read, so
   * each nested access then fires onRead — provide it (ScopeFacade does).
   */
  getValueSilent?(key?: string): unknown;
  /**
   * `copy` is a full copy the scope made of `value`, a value it read, and hands to user code in its
   * place (`$batchArray`). A target that keeps rules by object identity (redaction) lets the copy carry
   * what the value carries. Optional: a target without such rules has nothing to do.
   */
  copyOf?(copy: unknown, value: unknown): void;

  // Input & environment (readonly, NOT tracked)
  getArgs<T = Record<string, unknown>>(): T;
  getEnv(): Readonly<ExecutionEnv>;
  /** The attempt the stage function runs in — its signal, its cap and the time left (P1b). */
  getAttempt(): AttemptContext;
  /** A call to an outside system on the attempt runner, recorded under this stage (P2). */
  call<R>(
    target: string,
    fn: (attempt: AttemptContext) => Promise<R> | R,
    policy?: RetryPolicy,
    options?: CallOptions,
  ): Promise<R>;

  // ScopeRecorder management
  attachScopeRecorder(recorder: ScopeRecorder): void;
  detachScopeRecorder(recorderId: string): void;
  getScopeRecorders(): ScopeRecorder[];

  // Diagnostics
  addDebugInfo(key: string, value: unknown): void;
  addDebugMessage(value: unknown): void;
  addErrorInfo(key: string, value: unknown): void;
  addMetric(name: string, value: unknown): void;
  addEval(name: string, value: unknown): void;

  // Emit channel (Phase 3) — structured user-authored events to EmitRecorders.
  emitEvent(name: string, payload?: unknown): void;

  // Detach (T4) — fire-and-forget child flowcharts. ScopeFacade
  // delegates to `detach/spawn`, minting refIds from this stage's
  // runtimeStageId for diagnostic correlation.
  detachAndJoinLater(driver: DetachDriver, child: FlowChart, input?: unknown): DetachHandle;

  detachAndForget(driver: DetachDriver, child: FlowChart, input?: unknown): void;
}

// -- ScopeMethods ------------------------------------------------------------
// $-prefixed escape hatches. Non-enumerable on the proxy -- don't appear in
// Object.keys(), destructuring, or for...in. Only state keys are visible.

export interface ScopeMethods {
  // State (untyped escape hatch -- for dynamic keys, redaction, description)
  /**
   * Reads a value. Use it when you know the name of the key only while the step runs.
   *
   * @param key - The key in the state.
   */
  $getValue(key: string): unknown;
  /**
   * Writes a value. Use it when you know the name of the key only while the step runs.
   *
   * @param key - The key in the state.
   * @param value - The new value.
   * @param shouldRedact - With `true`, the notes get a placeholder and not the value.
   * @param description - A note about the change.
   */
  $setValue(key: string, value: unknown, shouldRedact?: boolean, description?: string): void;
  /**
   * Merges into a value. A list gets the items it does not have yet, an object the new and the changed keys. A number
   * or a text is replaced.
   *
   * @param key - The key in the state.
   * @param value - What to merge in.
   * @param description - A note about the change.
   */
  $update(key: string, value: unknown, description?: string): void;
  /**
   * Takes a key out of the state.
   *
   * @param key - The key in the state.
   * @param description - A note about the change.
   */
  $delete(key: string, description?: string): void;
  /**
   * Reads a value inside another one, by its way: `customer.address.city`.
   *
   * Proxy-synthesized: calls getValue(rootKey) then walks the nested path (lodash.get-style, no lodash dep). Not a direct delegation.
   *
   * @param dotPath - The names on the way, with a dot between them.
   */
  $read(dotPath: string): unknown;

  // Input & environment (readonly)
  /** Gives you the input of the run. A step cannot change it. */
  $getArgs<T = Record<string, unknown>>(): T;
  /** Gives you the `env` that the caller handed to the run, such as a trace id. */
  $getEnv(): Readonly<ExecutionEnv>;
  /**
   * Tells you about the current try: which one it is, how much time is left, and a `signal` to pass on.
   *
   * The attempt this stage function runs in (P1b): `attempt` / `of`, the `signal` to pass to `fetch` and SDK
   * calls (it aborts at the attempt's cap, the run's deadline, or a cancellation), and `timeLeftMs()` — the
   * milliseconds before the run's deadline (`Infinity` without one; reading it with a deadline marks the stage's
   * commit `untrackedSources: ['env']`). A stage with no retry policy and no deadline is attempt 1 of 1.
   */
  $attempt(): AttemptContext;
  /**
   * Calls an outside system from inside a step, and writes down each try.
   *
   * A call to an outside system, made inside this stage (P2): `fn` runs on the attempt runner under `policy`
   * (none = ONE attempt — still recorded), and every attempt is an `AttemptRecord` of kind `'call'` on this
   * stage's node and on `onAttempt`, with its timing, outcome, category and decision. It runs under this stage
   * attempt's time and signal — pass `t.signal` on. `target` is a NAME from code (1–128 characters, no control
   * character), never a value. A malformed call (target, `fn`, policy) or one from an attempt that already ended
   * THROWS at the call, synchronously, like every scope refusal — it is the stage's code breaking its contract; a
   * call that runs and fails REJECTS with its last attempt's own error. A call that changes an outside system
   * declares it in `options` (`{ touches, idempotencyKey }`, P3): a touching call that may retry needs a key, every
   * record carries its `effect`, and a call that ends without an answer after any attempt of unknown effect rejects
   * with `UnknownEffectError`.
   *
   * ```typescript
   * const quote = await scope.$call('stripe.quotes.create', (t) => stripe.quotes.create(body, { signal: t.signal }),
   *   { attempts: 3, timeoutMs: 10_000 });
   * ```
   *
   * @param target - A name for what you call, such as `'stripe.charge'`.
   * @param fn - Makes the call. It gets the current try, with a `signal` to pass on.
   * @param policy - How often to try and how long to wait, as for `retry()`.
   * @param options - The outside system that the call changes, and the key it is made with.
   */
  $call<R>(
    target: string,
    fn: (attempt: AttemptContext) => Promise<R> | R,
    policy?: RetryPolicy,
    options?: CallOptions,
  ): Promise<R>;

  // Observability — legacy diagnostic primitives.
  //
  // As of Phase 3 these ALSO dispatch on the emit channel (in addition to
  // their existing `DiagnosticCollector` side-bag writes for snapshot
  // inclusion). Any attached `EmitRecorder` will see these events with
  // the corresponding namespaced names:
  //
  //   $debug(key, value)    -> emits `log.debug.${key}`
  //   $error(key, value)    -> emits `log.error.${key}`
  //   $metric(name, value)  -> emits `metric.${name}`
  //   $eval (name, value)   -> emits `eval.${name}`
  //   $log(value)           -> emits `log.debug.messages`
  //
  // This makes the calls observable in real time — no loss of backward
  // compat; the side bag continues to populate for consumers that inspect
  // the snapshot directly.
  /**
   * Notes something under a name, to find a fault later.
   *
   * @param key - A name for it.
   * @param value - What you want to note.
   */
  $debug(key: string, value: unknown): void;
  /**
   * Notes something about this step, beside the state.
   *
   * @param value - What you want to note.
   */
  $log(value: unknown): void;
  /**
   * Notes something that went wrong. The step goes on.
   *
   * @param key - A name for it.
   * @param value - What you want to note.
   */
  $error(key: string, value: unknown): void;
  /**
   * Notes a number that you measured.
   *
   * @param name - A name for it.
   * @param value - The number.
   */
  $metric(name: string, value: unknown): void;
  /**
   * Notes how good an answer was.
   *
   * @param name - A name for it.
   * @param value - The score.
   */
  $eval(name: string, value: unknown): void;

  // ScopeRecorder management
  $attachScopeRecorder(recorder: ScopeRecorder): void;
  $detachScopeRecorder(recorderId: string): void;
  $getScopeRecorders(): ScopeRecorder[];

  /**
   * Changes a list many times, and writes it down once.
   *
   * Batch-mutate an array key in a single clone+write cycle.
   *
   * Every `scope.items.push(x)` clones the entire array and commits it — O(N) per call.
   * For N mutations on an M-length array that is O(N×M). Use `$batchArray` to clone once,
   * apply all mutations inside `fn`, then commit once — O(M) total.
   *
   * ```typescript
   * // Before: 1000 clones × growing array = O(N²)
   * for (let i = 0; i < 1000; i++) scope.items.push(i);
   *
   * // After: 1 clone + 1 commit = O(N)
   * scope.$batchArray('items', (arr) => {
   *   for (let i = 0; i < 1000; i++) arr.push(i);
   * });
   * ```
   *
   * `fn` receives a plain (non-proxy) mutable **deep copy** (`structuredClone`) of the
   * current array — "clone once" means the elements too. Mutating an element inside `fn`
   * (`arr[0].n = 9`) changes the copy and lands in the one committed write; the value in
   * state is never touched (9.22.0 — a shallow copy used to share the committed elements,
   * so an element edit changed committed state in place with no trace row).
   *
   * Mutations inside `fn` are NOT tracked individually — only the final committed array
   * appears in the narrative as a single write. If the key does not exist or is not an
   * array, `fn` receives an empty array and the result is committed as the new value.
   *
   * If `fn` throws, `setValue` is never called and state remains unchanged (atomic on
   * error). The exception propagates to the caller.
   *
   * `key` is untyped (`string`) — TypeScript will not catch typos. `arr` is typed as
   * `unknown[]` because `ScopeMethods` is not parameterized by `T`; cast inside `fn`
   * when element types are known: `(arr as string[]).push(x)`.
   *
   * @param key - The key of the list.
   * @param fn - Gets a copy of the list, and changes it.
   */
  $batchArray(key: string, fn: (arr: unknown[]) => void): void;

  // Observability — Emit channel (Phase 3)
  /**
   * Tells the recorders something that does not belong in the state.
   *
   * Fire a structured event to every attached recorder implementing
   * `onEmit`. The primary primitive for consumer-authored observability
   * events (LLM tokens, billing metrics, domain milestones, etc.) that
   * shouldn't live in scope state.
   *
   * Synchronous, pass-through — delivered to recorders immediately, in
   * call order. Zero-allocation when no recorders are attached.
   *
   * ## Naming convention
   *
   * Use hierarchical dotted names: `'<namespace>.<category>.<event>'`.
   * Examples:
   *   - `'agentfootprint.llm.tokens'`
   *   - `'myapp.billing.spend'`
   *   - `'auth.check.denied'`
   *
   * The library stays vocabulary-agnostic — no central registry, no
   * reserved prefixes. Namespace prefixes prevent collisions across
   * libraries and apps naturally.
   *
   * ## Redaction
   *
   * If `RedactionPolicy.emitPatterns` matches the name, the payload is
   * replaced with `'[REDACTED]'` before dispatch. No recorder ever sees
   * the raw value for redacted event names.
   *
   * @param name - A name for the event, such as `'myapp.billing.spend'`.
   * @param payload - What you want to tell. Its shape is yours: the library does not look inside.
   *
   * @example
   * ```typescript
   * scope.$emit('agentfootprint.llm.tokens', { input: 100, output: 50 });
   * scope.$emit('myapp.decision', { branch: 'approved', confidence: 0.92 });
   * ```
   */
  $emit(name: string, payload?: unknown): void;

  // Detach — fire-and-forget child flowchart execution.
  //
  // `$detachAndJoinLater(driver, child, input?)` schedules the child via
  // the given driver and returns a `DetachHandle` the consumer can read
  // synchronously (`.status`) or await (`.wait()`). The parent stage
  // does NOT block on the child — it returns to the agent loop the
  // moment the driver's `schedule()` returns (passive recorder rule).
  //
  // `$detachAndForget(driver, child, input?)` discards the handle —
  // useful for fire-and-forget telemetry where the caller never needs
  // to know how the child finished. Errors still land on the (now-
  // dropped) handle and go silent unless an observer surfaces them.
  //
  // Driver is REQUIRED — there's no library-default. Pass e.g.
  // `microtaskBatchDriver` (from 'footprintjs/detach') or your own
  // custom driver. Explicit passing avoids global state and keeps the
  // engine free of driver imports.
  /**
   * Starts another flow from inside a step, and gives you a handle, so that you can wait for it later.
   *
   * @param driver - Decides when the other flow starts, such as `microtaskBatchDriver`.
   * @param child - The flow to start.
   * @param input - What the other flow gets as its input.
   */
  $detachAndJoinLater(driver: DetachDriver, child: FlowChart, input?: unknown): DetachHandle;

  /**
   * Starts another flow from inside a step, and does not wait for it.
   *
   * @param driver - Decides when the other flow starts, such as `microtaskBatchDriver`.
   * @param child - The flow to start.
   * @param input - What the other flow gets as its input.
   */
  $detachAndForget(driver: DetachDriver, child: FlowChart, input?: unknown): void;

  // Pipeline control
  /**
   * Stops the flow that this step is in, and so ends a loop. One of many at once, a picked way of a selector, and an
   * inner flow without `propagateBreak` stop only themselves.
   *
   * Stop the current execution context.
   *
   * - **In a top-level chart:** the traverser exits cleanly after this stage
   *   completes.
   * - **In a fork child or a selector's branch:** only that branch stops, and
   *   the stage after the fork still runs. A decider's branch stops the chart.
   * - **Inside a subflow:** by default, only the subflow's own execution
   *   stops; control returns to the parent as normal. If the subflow is
   *   mounted with `propagateBreak: true`, the break signal (and its
   *   optional reason) propagates up to the parent scope, terminating the
   *   outer loop too. See `SubflowMountOptions.propagateBreak`.
   *
   * It does not leave your function: write `return scope.$break(reason)`. A step may not ask a question after it
   * (`interrupt()`, or what a pausable `execute` returns): that stops the whole run with an error. Ask first.
   *
   * @param reason - Why, in your own words. Recorders hear it.
   *
   *   Propagates to `FlowBreakEvent.reason` so recorders and custom narratives can surface it, served under
   *   the run's redaction policy. Defaults to undefined.
   */
  $break(reason?: string): void;

  // Escape hatch -- unwrap to underlying ReactiveTarget
  $toRaw(): ReactiveTarget;
}

// -- TypedScope<T> -----------------------------------------------------------
// The consumer-facing type. T is the user's state interface.
// Property access is typed; $-methods provide escape hatches.

export type TypedScope<T extends object = Record<string, unknown>> = T & ScopeMethods;

// -- ReactiveOptions ---------------------------------------------------------
// Configuration passed to createTypedScope.

export interface ReactiveOptions {
  /** Optional path-aware read port. Supplied by the built-in factory only when requested by run policy. */
  readNested?: (segments: readonly string[]) => unknown;
  /** Reports when the path-aware scope returns data it cannot observe at member granularity. */
  onNestedReadGap?: () => void;
  /**
   * Pipeline break function — injected by StageRunner after scope creation.
   * Accepts an optional reason string that propagates to `FlowBreakEvent`
   * and (when `propagateBreak` is set on a mount) up to the parent scope.
   */
  breakPipeline?: (reason?: string) => void;
}

// -- Internal: $-method name set ---------------------------------------------
// Used by the Proxy get trap to distinguish $-methods from state keys.

export const SCOPE_METHOD_NAMES = new Set<string>([
  '$getValue',
  '$setValue',
  '$update',
  '$delete',
  '$read',
  '$getArgs',
  '$getEnv',
  '$attempt',
  '$call',
  '$debug',
  '$log',
  '$error',
  '$metric',
  '$eval',
  '$attachScopeRecorder',
  '$detachScopeRecorder',
  '$getScopeRecorders',
  '$batchArray',
  '$break',
  '$emit',
  '$detachAndJoinLater',
  '$detachAndForget',
  '$toRaw',
]);
