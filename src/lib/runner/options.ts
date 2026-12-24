/**
 * options — the executor's construction options and how they resolve (F9).
 *
 * `FlowChartExecutorOptions` is the public options object;
 * `resolveExecutorArgs` turns either constructor form (options object, or a
 * bare `ScopeFactory`) into the `ExecutorArgs` the executor keeps for every leg.
 */

import type { Meta } from 'foottrace';
import type { RecordEntry } from 'foottrace/write';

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
import { booleanSetting, captureFlag, pickDials } from '../memory/runPolicy.js';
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
   * Where the record goes while the run is at work, such as a file. So it is there even when the run never ends.
   *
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
  /** Your functions that get the words of a streaming step. */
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

function requireCoverage(feature: string, coverage: boolean | undefined, needsExtent = false) {
  if (coverage !== true)
    throw new TypeError(feature + ' requires captureCoverage: true' + (needsExtent ? ' and captureExtent: true' : ''));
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
  // Validate every prerequisite against the same setting that reaches the run.
  const coverage = booleanSetting('captureCoverage', opts.captureCoverage);
  if (explainCapture) requireCoverage('explain(true)', coverage);
  const extent = captureFlag(opts, 'captureExtent');
  if (extent) requireCoverage('captureExtent', coverage);
  const closure = captureFlag(opts, 'captureClosure');
  if (closure) requireCoverage('captureClosure', extent && coverage, true);
  const dials = pickDials(opts);
  const sink = opts.sink !== undefined ? resolveRecordSink(opts.sink) : undefined;
  if (sink?.capture) requireCoverage('sink.capture', coverage);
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
    ...(coverage && { captureCoverage: true }),
    ...(explainCapture && { explainCapture }),
    ...(extent && { captureExtent: true }),
    ...(closure && { captureClosure: true }),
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
