/**
 * options — the executor's construction options and how they resolve (F9).
 *
 * `FlowChartExecutorOptions` is the public options object;
 * `resolveExecutorArgs` turns either constructor form (options object, or a
 * bare `ScopeFactory`) into the `ExecutorArgs` the executor keeps for every leg.
 */

import type { Meta } from 'foottrace';
import { type ReadSourceLimits, type RecordEntry, RecordFrame } from 'foottrace/write';

import type { RunCorrelation } from '../attempt/types.js';
import type { FlowChart } from '../builder/types.js';
import type { ExplainCaptureFactory } from '../capture/explainCoverage.js';
import { explainOptionsFor } from '../capture/explainOptions.js';
import {
  type SubflowCaptureOptions,
  type SubflowCapturePort,
  resolveSubflowCapture,
} from '../capture/subflowCapability.js';
import type { ResumeEntry } from '../engine/handlers/ResumeEntry.js';
import type { ScopeFactory, StreamHandlers } from '../engine/types.js';
import { nativeMountPort } from '../memory/nativeMountPort.js';
import type { RunDials } from '../memory/runPolicy.js';
import { pickDials } from '../memory/runPolicy.js';
import type { RedactionMarks } from '../pause/types.js';
import type { ScopeProtectionMode } from '../scope/protection/types.js';
import { ScopeFacade } from '../scope/ScopeFacade.js';
import type { ExecutionRuntime } from './ExecutionRuntime.js';
import { type RecordSinkOption, type ResolvedRecordSink, type RunRecord, resolveRecordSink } from './recordSink.js';

/** Default scope factory — creates a plain ScopeFacade for each stage. */
const defaultScopeFactory: ScopeFactory = (ctx, stageName, readOnly, env) =>
  new ScopeFacade(ctx, stageName, readOnly, env);

/**
 * Options object for `FlowChartExecutor` — preferred over positional params.
 *
 * ```typescript
 * const ex = new FlowChartExecutor(chart, {
 *   scopeFactory: myFactory,
 *   defaultValuesForContext: { ... },
 * });
 * ```
 *
 * **Sync note for maintainers:** a field added here must also be added to
 * `ExecutorArgs` and `resolveExecutorArgs` below, or it is accepted and never
 * applied. The DIALS are the exception: they come from `RunDials` and travel
 * whole as `dials`.
 *
 * **TScope inference note:** When using the options-object form with a custom scope,
 * TypeScript cannot infer `TScope` through the options object. Pass the type
 * explicitly: `new FlowChartExecutor<TOut, MyScope>(chart, { scopeFactory })`.
 */
export interface FlowChartExecutorOptions<TScope = any> extends RunDials, SubflowCaptureOptions {
  // ── Common options (most callers need only these) ────────────────────────

  /** Custom scope factory. Defaults to TypedScope or ScopeFacade auto-detection. */
  scopeFactory?: ScopeFactory<TScope>;

  // ── Context options ──────────────────────────────────────────────────────

  /**
   * Default values for the shared context. Merged with `initialContext` **once**, when the run's
   * state is created (top-level keys; a key in `initialContext` wins). Never re-applied: a stage
   * that deletes or overwrites a defaulted key keeps that change.
   */
  defaultValuesForContext?: unknown;
  /**
   * Initial context values. Merged with `defaultValuesForContext` **once**, when the run's state
   * is created; on a top-level key both set, this value wins.
   */
  initialContext?: unknown;
  /** Read-only input accessible via `scope.$getArgs()` — never tracked or written. */
  readOnlyContext?: unknown;

  // ── Observability cost options ────────────────────────────────────────────
  // The four dials — `readTracking`, `writeTracking`, `commitValues`,
  // `writeProvenance` — are inherited from `RunDials` (memory/runPolicy.ts,
  // where each is documented): the executor picks them off this object and
  // builds the run's ONE policy from them (F5).

  // ── The crash-safe record (10.1, P6) ─────────────────────────────────────

  /**
   * Where the run's record goes AS IT LANDS, so a run that never finishes still leaves it: every log of the run
   * (the root and each subflow mount) hands the sink its `opened` base, each commit, a note per attempt that ended,
   * and its `closed` outcome. `fileSink(path)` (`footprintjs/sinks`, Node) or `memorySink()` (`foottrace/write`);
   * read it back with `readStoredRecord` (`foottrace`). The redaction policy applies before any entry is written.
   * A failing sink never stops the run (`onFailure: 'report'`, the default) — `getSnapshot().sink` counts what was
   * lost. See the guide's "A crash-safe record".
   *
   * @example
   * ```typescript
   * const executor = new FlowChartExecutor(chart, { sink: fileSink('/var/footprint/run.jsonl') });
   * ```
   */
  sink?: RecordSinkOption;

  /** Opt in to a versioned, memory-only root-log capture note on snapshots (#111 stage 1). */
  captureCoverage?: boolean;
  /** Opt in to bounded native invocation bookkeeping. Requires captureCoverage; never attests closed capture. */
  captureExtent?: boolean;
  /** Preserve a bounded immutable native root prefix, separately from live snapshots. Requires both capture options. */
  captureClosure?: boolean;

  // ── Advanced / escape-hatch options (most callers do not need these) ─────

  /**
   * Custom error classifier for throttling detection. Return `true` if a fork
   * child's error represents a rate-limit or backpressure condition; the
   * executor then fires `FlowRecorder.onThrottled` for that child (9.39.0 —
   * an EVENT, not a state key: the `monitor.isThrottled` write it replaced
   * never landed). The child's failure is otherwise handled as before.
   * Defaults to no throttling classification.
   */
  throttlingErrorChecker?: (error: unknown) => boolean;
  /** Handlers for streaming stage lifecycle events (see `addStreamingFunction`). */
  streamHandlers?: StreamHandlers;
  /** Scope protection mode for TypedScope direct-assignment detection. */
  scopeProtectionMode?: ScopeProtectionMode;
}

/** What the executor keeps from construction — read by every leg (`run()` / `resume()`). */
export interface ExecutorArgs<TOut, TScope> {
  flowChart: FlowChart<TOut, TScope>;
  scopeFactory: ScopeFactory<TScope>;
  defaultValuesForContext?: unknown;
  initialContext?: unknown;
  readOnlyContext?: unknown;
  throttlingErrorChecker?: (error: unknown) => boolean;
  streamHandlers?: StreamHandlers;
  scopeProtectionMode?: ScopeProtectionMode;
  /** The dials as given (absent = default) — the run's policy is built from them per leg. */
  dials: RunDials;
  subflowCapture?: SubflowCapturePort;
  /** The record sink, resolved and checked at construction (10.1, P6). */
  sink?: ResolvedRecordSink;
  captureCoverage?: boolean;
  explainCapture?: ExplainCaptureFactory & {
    prepareStoredControl?(chart: FlowChart<TOut, TScope>): PreparedStoredControl<TOut, TScope> | undefined;
  };
  captureExtent?: boolean;
  captureClosure?: boolean;
}

/** Private result prepared by the optional producer before host callbacks. */
export interface PreparedStoredControl<TOut, TScope> {
  readonly root: FlowChart<TOut, TScope>['root'];
  readonly stageMap: FlowChart<TOut, TScope>['stageMap'];
  retain(entry: RecordEntry): void;
  attach(runtime: ExecutionRuntime): void;
}

/** Capture options must be own data, including when the object inherits unrelated defaults. */
function dataOption(options: object, name: string) {
  const field = Object.getOwnPropertyDescriptor(options, name);
  if (field && !Object.hasOwn(field, 'value')) throw new TypeError(name + ' must be plain data');
  return field?.value;
}

function captureFlag(options: object, name: string): boolean | undefined {
  const value = dataOption(options, name);
  if (value !== undefined && typeof value !== 'boolean') throw new TypeError(name + ' must be a boolean');
  return value;
}

/**
 * Resolve either constructor form. The 2-param form is the options form with
 * only `scopeFactory`; the scope factory falls back to the chart's, then to a
 * plain `ScopeFacade`.
 */
export function resolveExecutorArgs<TOut, TScope>(
  flowChart: FlowChart<TOut, TScope>,
  factoryOrOptions: ScopeFactory<TScope> | FlowChartExecutorOptions<TScope> | undefined,
): ExecutorArgs<TOut, TScope> {
  nativeMountPort.prepare?.(flowChart);
  const subflowCapture = resolveSubflowCapture(factoryOrOptions ?? {});
  const opts: FlowChartExecutorOptions<TScope> =
    typeof factoryOrOptions === 'function' ? { scopeFactory: factoryOrOptions } : factoryOrOptions ?? {};
  const explainCapture = explainOptionsFor(opts);
  if (explainCapture && opts.captureCoverage !== true)
    throw new TypeError('explain(true) requires captureCoverage: true');
  const extent = captureFlag(opts, 'captureExtent');
  if (extent === true && opts.captureCoverage !== true)
    throw new TypeError('captureExtent requires captureCoverage: true');
  const closure = captureFlag(opts, 'captureClosure');
  if (closure === true && (extent !== true || opts.captureCoverage !== true))
    throw new TypeError('captureClosure requires captureCoverage: true and captureExtent: true');
  const source = dataOption(opts, 'readSources');
  const evaluations = captureFlag(opts, 'captureEvaluations');
  const dialInput = Object.create(opts, { readSources: { value: source }, captureEvaluations: { value: evaluations } });
  const dials = pickDials(dialInput);
  if (source !== undefined && typeof source !== 'boolean') {
    const limits =
      source && typeof source === 'object' && !Array.isArray(source)
        ? Object.getOwnPropertyDescriptor(source, 'limits')
        : undefined;
    if (
      !limits ||
      !Object.hasOwn(limits, 'value') ||
      !limits.value ||
      typeof limits.value !== 'object' ||
      Array.isArray(limits.value)
    )
      throw new TypeError('readSources must be a boolean or an object with limits');
    // Capture a plain immutable settings snapshot; no app getter runs and later edits cannot resize a run.
    const copied: Record<string, number> = Object.create(null);
    const fields: readonly (keyof ReadSourceLimits)[] = [
      'maxOccurrences',
      'maxPerExecution',
      'maxBytes',
      'maxOrigins',
      'maxStaging',
    ];
    for (const key of fields) {
      const limit = Object.getOwnPropertyDescriptor(limits.value, key);
      if (!limit) continue;
      if (!Object.hasOwn(limit, 'value')) throw new TypeError('readSources limits must be plain values');
      copied[key] = limit.value;
    }
    dials.readSources = Object.freeze({ limits: Object.freeze(copied) });
  }
  if (evaluations) {
    if (!dials.readSources || dials.writeProvenance !== 'reads-prefix')
      throw new TypeError("captureEvaluations requires readSources and writeProvenance: 'reads-prefix'");
    if (dataOption(RecordFrame, 'supportsEvaluations') !== true)
      throw new TypeError('captureEvaluations requires a foottrace writer with evaluation support');
  }
  if (opts.captureCoverage !== undefined && typeof opts.captureCoverage !== 'boolean') {
    throw new TypeError('captureCoverage must be a boolean');
  }
  const sink = opts.sink !== undefined ? resolveRecordSink(opts.sink) : undefined;
  if (sink?.capture && opts.captureCoverage !== true)
    throw new TypeError('sink.capture requires captureCoverage: true');
  return {
    flowChart,
    scopeFactory: opts.scopeFactory ?? flowChart.scopeFactory ?? (defaultScopeFactory as ScopeFactory<TScope>),
    defaultValuesForContext: opts.defaultValuesForContext,
    initialContext: opts.initialContext,
    readOnlyContext: opts.readOnlyContext,
    throttlingErrorChecker: opts.throttlingErrorChecker,
    streamHandlers: opts.streamHandlers,
    scopeProtectionMode: opts.scopeProtectionMode,
    dials,
    ...(subflowCapture && { subflowCapture }),
    ...(opts.captureCoverage === true && { captureCoverage: true }),
    ...(explainCapture && { explainCapture }),
    ...(extent === true && { captureExtent: true }),
    ...(closure === true && { captureClosure: true }),
    ...(sink && { sink }),
  };
}

/** @internal Construction-only overrides for a native traversal leg; never an application option. */
export interface TraverserOverrides<TOut = any, TScope = any> {
  storedControl?: PreparedStoredControl<TOut, TScope>;
  initialContext?: unknown;
  preserveRecorders?: boolean;
  existingRuntime?: InstanceType<typeof ExecutionRuntime>;
  /** The resume's one-shot re-entry (`resume.ts`); the traverser still walks the REAL chart. */
  resume?: ResumeEntry<TOut, TScope>;
  /** The redaction the paused run had made (names only) — the resumed leg's rule starts from it. */
  redactionMarks?: RedactionMarks;
  /** The leg's correlation, resolved from its env before anything moved (`resolveCorrelation`). */
  correlation?: RunCorrelation;
  /** The leg's record (10.1, P6): its sink, and the meta a NEW root log opens with. */
  record?: { link: RunRecord; meta?: Meta };
}

/** Capture the admitted chart before caller or setup callbacks can change a future root. */
export function prepareExecutionChart<TOut, TScope>(
  args: ExecutorArgs<TOut, TScope>,
  redacted: boolean,
): PreparedStoredControl<TOut, TScope> | undefined {
  const { flowChart, sink } = args;
  const prepareStoredControl = sink && !redacted && args.explainCapture?.prepareStoredControl;
  nativeMountPort.prepare?.(flowChart, Boolean(prepareStoredControl));
  return prepareStoredControl ? prepareStoredControl(flowChart) : undefined;
}
