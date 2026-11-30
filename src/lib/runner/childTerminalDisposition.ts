import type { FlowChart } from '../builder/types.js';
import type { StageNode } from '../engine/graph/StageNode.js';
import {
  nativeChildExecutors,
  nativeFrames,
  terminalLegs,
  terminalRequests,
} from '../engine/terminalDispositionPort.js';
import { observeOrdinaryPromiseRejection } from '../filter/firstMatch.js';
import { canonicalRunComponentRoot } from '../memory/RunComponent.js';
import type { RunFrame } from '../memory/RunFrame.js';
import type { StageContext } from '../memory/StageContext.js';
import {
  type ChildContinuation,
  type ChildContinuationBinding,
  type ChildContinuationEntry,
  type ChildContinuationInitial,
  type ChildContinuationOutcome,
  type ChildExecutor,
  type ChildGate,
  type ChildLeg,
  type ResolveChild,
  buildChildContinuation,
} from './childContinuation.js';
import { armInlineRecipientEntry } from './inlineRecipientBinding.js';
import {
  type NativeInlineChildRecipients,
  isInlineInputSchemaFree,
  selectedChildInlineRecipients,
} from './nativeInlineRecipients.js';

export interface TerminalDispositionProducer<Value extends string> {
  /** Supply exactly one allowed value from the selected terminal stage's current native scope. */
  offer(scope: object, value: Value): boolean;
}

export interface TerminalDispositionRegistration<Value extends string> {
  /** Register the exact terminal node on the immutable, serial child chart served by the loader. */
  register(chart: FlowChart, terminal: StageNode): RegisteredTerminalDisposition<Value>;
}

export interface RegisteredTerminalDisposition<Value extends string> {
  readonly producer: TerminalDispositionProducer<Value>;
}

export interface CommittedTerminalDisposition<Value extends string> extends ChildContinuationBinding {
  readonly value: Value;
  readonly runId: string;
  readonly runtimeStageId: string;
  readonly attempt: number;
  /** Unique to this native commit, including a commit with no state change. Process-local only. */
  readonly commit: symbol;
  readonly revision: number;
  readonly consumedGate?: ChildGate;
}

export interface ChildContinuationWithTerminalDisposition<Value extends string> extends ChildContinuation {
  /** Check current host authority synchronously after qualification and just before entering the native executor. */
  advanceWithAdmission(entry: ChildContinuationEntry, admitEntry: () => boolean): Promise<ChildContinuationOutcome>;
  /** Take the exact finished leg's private disposition at most once. Never serialize the result. */
  takeTerminalDisposition(): CommittedTerminalDisposition<Value> | undefined;
}

interface TerminalSpec {
  readonly chart: FlowChart;
  readonly chartRoot: StageNode;
  readonly root: object;
  readonly serial: ReadonlySet<object>;
  readonly terminal: object;
  readonly openOffers: WeakMap<object, (value: unknown) => boolean>;
}
const registrations = new WeakMap<object, TerminalSpec>();

/** Check whether this loaded module issued the exact registration. */
export function isTerminalDispositionRegistration(value: unknown): boolean {
  return typeof value === 'object' && value !== null && registrations.has(value);
}

const signalAborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, 'aborted')!.get!;

function stillActive(signal: AbortSignal | undefined, sources: readonly AbortSignal[]): boolean {
  try {
    return !(signal && signalAborted.call(signal)) && !sources.some((source) => signalAborted.call(source));
  } catch {
    // Native cancellation state cannot be verified for a non-native signal lookalike.
    return false;
  }
}

function serialNodes(root: StageNode): ReadonlySet<object> {
  const nodes = new Set<object>();
  for (let node: StageNode | undefined = root; node; node = node.next) {
    const identity = canonicalRunComponentRoot(node);
    if (
      nodes.has(identity) ||
      node.isLoopRef ||
      node.children?.length ||
      node.deciderFn ||
      node.selectorFn ||
      node.nextNodeSelector ||
      node.isSubflowRoot ||
      node.isDynamicParallel
    )
      throw new TypeError('Terminal disposition requires a serial child');
    nodes.add(identity);
  }
  return nodes;
}

/** Declare the bounded business values. Keep the producer in the registered chart and the registration in the host. */
export function declareTerminalDisposition<const Value extends string>(
  values: readonly Value[],
): TerminalDispositionProducer<Value> & TerminalDispositionRegistration<Value> {
  const names = Array.isArray(values) ? [...values] : [];
  if (
    names.length === 0 ||
    names.length > 16 ||
    names.some((value) => typeof value !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/.test(value))
  )
    throw new TypeError('Invalid terminal disposition values');
  const allowed = new Set(names);
  const openOffers = new WeakMap<object, (value: unknown) => boolean>();
  const producer = Object.freeze({
    offer(scope: object, value: Value) {
      return openOffers.get(scope)?.(allowed.has(value) ? value : undefined) ?? false;
    },
  });
  return Object.freeze({
    ...producer,
    register(chart: FlowChart, terminal: StageNode) {
      const serial = serialNodes(chart.root);
      const identity = canonicalRunComponentRoot(terminal);
      if (!serial.has(identity) || terminal.next !== undefined || typeof terminal.fn !== 'function') {
        throw new TypeError('Expected the exact last stage of the registered child');
      }
      const registration = Object.freeze({ producer });
      registrations.set(registration, {
        chart,
        chartRoot: chart.root,
        root: canonicalRunComponentRoot(chart.root),
        serial,
        terminal: identity,
        openOffers,
      });
      return registration;
    },
  });
}

interface AttemptCell {
  readonly context: StageContext;
  readonly ordinal: number;
  readonly scope: object;
  value?: string;
}
interface Ready<Value extends string> {
  readonly evidence: CommittedTerminalDisposition<Value>;
  cancelled(): boolean;
}

/** Match the effective data method without running a decorator or an accessor on the executor. */
function hasNativeMethod(executor: object, name: keyof ChildExecutor, original: unknown): boolean {
  for (let owner: object | null = executor; owner; owner = Object.getPrototypeOf(owner)) {
    const descriptor = Object.getOwnPropertyDescriptor(owner, name);
    if (descriptor) return Object.hasOwn(descriptor, 'value') && descriptor.value === original;
  }
  return false;
}

function admitLeg<Value extends string>(
  spec: TerminalSpec,
  executor: ChildExecutor,
  native: ChildExecutor,
  leg: ChildLeg,
  binding: ChildContinuationBinding,
  publish: (ready: Ready<Value>) => void,
) {
  let frame: RunFrame | undefined;
  let cancelled: (() => boolean) | undefined;
  let evidence: CommittedTerminalDisposition<Value> | undefined;
  let invalid = false;
  let pending: AttemptCell | undefined;
  const clear = () => {
    if (pending) spec.openOffers.delete(pending.scope);
    pending = undefined;
  };
  const open = (
    current: RunFrame,
    root: StageNode,
    signal: AbortSignal | undefined,
    sources: readonly AbortSignal[],
  ) => {
    if (frame || canonicalRunComponentRoot(root) !== spec.root) {
      invalid = true;
      return;
    }
    frame = current;
    cancelled = () => !stillActive(signal, sources);
    let selected = false;
    terminalLegs.set(current.runtime, {
      visit(node) {
        const identity = canonicalRunComponentRoot(node);
        if (!spec.serial.has(identity)) invalid = true;
        selected = identity === spec.terminal;
        clear();
        evidence = undefined;
      },
      attempt(context, scope, attempt) {
        if (!selected || invalid) return;
        clear();
        const cell: AttemptCell = { context, scope, ordinal: attempt?.attempt ?? 1 };
        pending = cell;
        let offered = false;
        spec.openOffers.set(scope, (value) => {
          if (!context.declaredInvocationOpen || pending !== cell) return false;
          if (offered || typeof value !== 'string') {
            offered = true;
            cell.value = undefined;
            return false;
          }
          offered = true;
          cell.value = value;
          return true;
        });
      },
      commit(context) {
        if (pending?.context !== context || pending.value === undefined) return;
        evidence = Object.freeze({
          ...binding,
          value: pending.value as Value,
          runId: current.origin.runId,
          runtimeStageId: context.runtimeStageId,
          attempt: pending.ordinal,
          commit: Symbol('terminal disposition commit'),
          revision: leg.revision,
          ...(leg.consumedGate && { consumedGate: Object.freeze({ ...leg.consumedGate }) }),
        });
        clear();
      },
    });
  };
  terminalRequests.set(executor, open);
  return {
    target: {
      run: (options) => native.run.call(executor, options),
      resume: (checkpoint, answer, options) => native.resume.call(executor, checkpoint, answer, options),
      getCheckpoint: () => native.getCheckpoint.call(executor),
    } satisfies ChildExecutor,
    finish(finished: boolean) {
      if (terminalRequests.get(executor) !== open) return;
      terminalRequests.delete(executor);
      if (frame) terminalLegs.delete(frame.runtime);
      clear();
      if (!finished || invalid || !evidence || !cancelled || cancelled()) return;
      publish({
        evidence,
        cancelled: () => cancelled!() || nativeFrames.get(executor) !== frame,
      });
    },
  };
}

function hostAdmitsEntry(admitEntry: () => boolean): boolean {
  try {
    if (typeof admitEntry !== 'function') return false;
    const decision: unknown = admitEntry();
    if (decision === true) return true;
    observeOrdinaryPromiseRejection(decision);
  } catch {
    // Keep host policy failures private and use the same admission refusal.
  }
  return false;
}

function isInlineChartRoot(spec: TerminalSpec): boolean {
  const root = Object.getOwnPropertyDescriptor(spec.chart, 'root');
  return root !== undefined && Object.hasOwn(root, 'value') && root.value === spec.chartRoot;
}

/**
 * Extend the ordinary child continuation with a private, single-use receipt.
 * Use the same registration when reconstructing the private continuation around a native v2 wait.
 */
export function createChildContinuationWithTerminalDisposition<Value extends string>(
  binding: ChildContinuationBinding,
  resolve: ResolveChild,
  initial: ChildContinuationInitial,
  registration: RegisteredTerminalDisposition<Value>,
  recipients?: NativeInlineChildRecipients,
): ChildContinuationWithTerminalDisposition<Value> {
  const spec = registrations.get(registration);
  if (!spec) throw new TypeError('Unrecognized terminal disposition registration');
  let ready: Ready<Value> | undefined;
  const continuation = buildChildContinuation(binding, resolve, initial, (executor, leg, selected, shouldEnter) => {
    const native = nativeChildExecutors.get(executor);
    if (!native || native[0] !== spec.chart) return;
    const matchesRoot = recipients === undefined ? spec.chart.root === spec.chartRoot : isInlineChartRoot(spec);
    if (!matchesRoot || terminalRequests.has(executor)) return;
    const [run, resume, getCheckpoint] = native[1] as readonly [
      ChildExecutor['run'],
      ChildExecutor['resume'],
      ChildExecutor['getCheckpoint'],
    ];
    const entry = leg.consumedGate ? 'resume' : 'run';
    const method = leg.consumedGate ? resume : run;
    if (!hasNativeMethod(executor, entry, method) || !hasNativeMethod(executor, 'getCheckpoint', getCheckpoint)) return;
    const methods = { run, resume, getCheckpoint };
    if (recipients === undefined) {
      if (shouldEnter && !shouldEnter()) return;
      return admitLeg<Value>(spec, executor, methods, leg, selected, (result) => {
        ready = result;
      });
    }
    if (!shouldEnter) return;
    const recipientsForLeg = selectedChildInlineRecipients(recipients, executor, selected, leg);
    recipientsForLeg.prepare(executor);
    if (!shouldEnter()) return;
    if (!isInlineChartRoot(spec) || !isInlineInputSchemaFree(spec.chart)) return;
    const detach = armInlineRecipientEntry(executor, recipientsForLeg);
    try {
      const admitted = admitLeg<Value>(spec, executor, methods, leg, selected, (result) => {
        ready = result;
      });
      return {
        target: admitted.target,
        finish: (finished: boolean) => {
          detach();
          admitted.finish(finished);
        },
      };
    } finally {
      if (!terminalRequests.has(executor)) detach();
    }
  });
  return {
    advance: (entry) => continuation.advance(entry),
    advanceWithAdmission(entry, admitEntry) {
      return continuation.advance(entry, () => hostAdmitsEntry(admitEntry));
    },
    takeTerminalDisposition() {
      if (ready?.cancelled()) ready = undefined;
      const evidence = ready?.evidence;
      ready = undefined;
      return evidence;
    },
  };
}
