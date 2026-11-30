/** Private native mount evidence. The writer proves a swap; the mount owner decides whether it yielded. */
import { RecordFrame } from 'foottrace/write';

import { terminalMounts } from './checkedTerminalMount.js';
import { type MountedDeclaration, createDeclaredMounts } from './declaredMountSettlement.js';
import {
  checkedMountLoopTarget,
  chooseCheckedMountBranch,
  enterCheckedMountNode,
  isCheckedMountExecution,
} from './declaredMountSuccessor.js';
import { detachedMapperPreparation } from './detachedMapperPreparation.js';
import {
  type MapperPreparation,
  type MountNode,
  type MountStamp,
  type SettledMapperRuntime,
  type SettledScopeMapping,
  type MountSuccessor,
  hasMountSettlementClaim,
  installNativeMountPort,
  unavailableMountSettlement,
} from './nativeMountPort.js';
import { type RunFrame, nativeMappingFrameFor, stageRunFrameFor } from './RunFrame.js';
import { prepareSettledMapper, settledMapperExposure } from './settledMapperScope.js';
import { compilerBranch, compilerFor, verifyCompiledStages } from './stageCompiler.js';
import { type StageContext, mountRecordFor } from './StageContext.js';

type Landing = { readonly kind: 'landed'; readonly generation: symbol } | { readonly kind: 'unlanded' };

interface ObservedWriter extends RecordFrame {
  observeCommit(): {
    commit(stamp: MountStamp): void;
    take(): Landing | undefined;
    dispose(): void;
  };
}

export function canObserveMountWriter(record: RecordFrame): record is ObservedWriter {
  return typeof (record as Partial<ObservedWriter>).observeCommit === 'function';
}

const registered = new WeakSet<object>();
const declared = createDeclaredMounts();
const admittedInputs = new WeakMap<RunFrame, object>();
const active = new WeakMap<StageContext, NativeMountSettlement>();
const routes = new WeakMap<StageContext, MountNode>();
const legacySuccessors = new WeakMap<StageContext, MountSuccessor>();
const writing = new WeakMap<StageContext, NativeMountSettlement>();
let pendingWrites = 0;

/** Bind only the next commit of this frame for the duration of the native call. */
function commitNativeMount(context: StageContext, settlement: NativeMountSettlement): void {
  if (writing.has(context)) throw new TypeError('Native mount is already committing');
  writing.set(context, settlement);
  pendingWrites++;
  try {
    context.commit();
  } finally {
    if (writing.delete(context)) pendingWrites--;
  }
}

/** Consume the override before calling the writer, which can re-enter. */
function takeNativeMountCommit(context: StageContext): NativeMountSettlement | undefined {
  if (pendingWrites === 0) return undefined;
  const settlement = writing.get(context);
  if (settlement) {
    writing.delete(context);
    pendingWrites--;
  }
  return settlement;
}

/** Declare the already qualified mapper internally. Pair validation and registration policy are separate. */
export function registerNativeMountSettlement(mapper: object): void {
  registered.add(mapper);
  installNativeMountPort(settlementPort);
}

export function offerNativeMountSettlement(options: object, source?: 'settled-scope'): void {
  declared.offer(options, source);
  installMountSettlementPort();
}

export function installMountSettlementPort(): void {
  installNativeMountPort(settlementPort);
}

/** Select the experimental checked profile before the native builder declares this offer. */
export function declareCheckedFunctionBranches(options: object): void {
  declared.checked(options);
}

export function requirePreparedMountInput(options: object, binding: unknown): void {
  const frame = nativeMappingFrameFor(binding);
  if (!frame || admittedInputs.get(frame) !== options) unavailableMountSettlement();
  admittedInputs.delete(frame);
}

const settlementPort: Parameters<typeof installNativeMountPort>[0] = {
  ...declared,
  ...settledMapperExposure,
  compiler: compilerFor,
  compilerBranch,
  registerEagerBranch(builder, node, stageMap, definitions, fresh) {
    const register = () => terminalMounts.registerEagerBranch(builder, node, stageMap, definitions, fresh);
    if (!compilerFor(builder)?.deferTerminal(register)) register();
  },
  prepare(graph, restored) {
    verifyCompiledStages(graph, restored);
    declared.prepare(graph, restored);
  },
  eagerRoot: terminalMounts.eagerRoot,
  resolve(authored, resolved, graph) {
    terminalMounts.resolve(authored, resolved);
    declared.resolve(authored, resolved, graph);
  },
  route(node, context, successor) {
    if (typeof successor === 'function') legacySuccessors.set(context, successor as MountSuccessor);
    if (declared.isMount(node) || isCheckedMountExecution(node)) routes.set(context, node);
  },
  enter(node, context, graph, overlay) {
    const expected = routes.get(context);
    if (expected !== undefined && expected !== node) unavailableMountSettlement();
    declared.guardMount(node, graph);
    enterCheckedMountNode(node, overlay, context);
  },
  choose: chooseCheckedMountBranch,
  loop: checkedMountLoopTarget,
  checked: isCheckedMountExecution,
  takeSuccessor(context) {
    const successor = legacySuccessors.get(context);
    if (successor) legacySuccessors.delete(context);
    return successor;
  },
  open(node, context, frame, signal, resuming) {
    const eager = terminalMounts.openEager(node, context, signal, resuming);
    const binding = declared.select(node);
    if (!binding && !usesNativeMountSettlement(node.subflowMountOptions?.outputMapper)) return eager && { eager };
    if (!canObserveMountWriter(RecordFrame.prototype)) throw new TypeError('Native mount writer unavailable');
    if (binding && resuming) throw new TypeError('Settled mounts require unpaused entry');
    return { eager, settlement: openNativeMountSettlement(context, frame, signal, binding) };
  },
  writer(context, record) {
    const mount = takeNativeMountCommit(context);
    return mount ? { commit: (stamp) => mount.write(record, stamp) } : undefined;
  },
  admit(node, context, signal) {
    if (
      !hasMountSettlementClaim(node.subflowMountOptions) &&
      !active.get(context)?.declared &&
      !usesNativeMountSettlement(node.subflowMountOptions?.outputMapper)
    )
      return;
    if (signal?.aborted) {
      const reason = signal.reason;
      throw reason instanceof Error ? reason : new Error(reason ?? 'Aborted');
    }
    const settlement = active.get(context);
    const binding = settlement?.declared;
    if (!binding) {
      takeParentSettlement(context);
      return;
    }
    settlement.verify('admission');
    // The hop may await before the next step. Verify and consume at that step's dispatch.
    let generation: symbol | undefined;
    return binding.open(
      () => settlement.verifyContinuation(generation),
      () => {
        generation = takeParentSettlement(context);
      },
    );
  },
};

function usesNativeMountSettlement(mapper: object | undefined): boolean {
  return mapper !== undefined && registered.has(mapper);
}

function openNativeMountSettlement(
  context: StageContext,
  frame: RunFrame | undefined,
  signal: AbortSignal | undefined,
  binding?: MountedDeclaration,
): NativeMountSettlement {
  const occurrence = context.runtimeStageId;
  if (frame?.origin.kind !== 'stage' || frame.retired || frame.origin.runtimeStageId !== occurrence) {
    throw new TypeError('Native mount writer unavailable');
  }
  const previous = active.get(context);
  if (previous?.alreadyLanded(frame, occurrence)) throw new TypeError('Native mount already landed');
  const settlement = new NativeMountSettlement(context, frame, occurrence, signal, binding);
  settlement.verify('entry');
  if (binding) admittedInputs.set(frame, binding.options);
  active.set(context, settlement);
  return settlement;
}

/** The immediate native parent handoff consumes the matching mount's one available admission. */
export function admitNativeMountParent(context: StageContext): boolean {
  return takeParentSettlementIfAvailable(context) !== undefined;
}

function takeParentSettlementIfAvailable(context: StageContext): symbol | undefined {
  const frame = stageRunFrameFor(context);
  return frame && active.get(context)?.take(frame, context.runtimeStageId);
}

function takeParentSettlement(context: StageContext): symbol {
  const generation = takeParentSettlementIfAvailable(context);
  if (!generation) throw new TypeError('Native mount has no admitted parent settlement');
  return generation;
}

export class NativeMountSettlement {
  #landing: { generation: symbol; address: readonly string[]; record: RecordFrame } | undefined;
  #yielded = false;
  #claimed = false;
  private readonly writer: RecordFrame | undefined;
  private readonly parentWriter: RecordFrame | undefined;
  private readonly entryAddress: readonly string[] | undefined;
  private readonly expectedAddress: readonly string[] | undefined;
  private declare verifyPreparedSources?: () => void;

  constructor(
    private readonly context: StageContext,
    private readonly parent: RunFrame,
    private readonly occurrence: string,
    private readonly signal: AbortSignal | undefined,
    readonly declared?: MountedDeclaration,
  ) {
    if (declared) {
      const writer = mountRecordFor(context);
      if (!canObserveMountWriter(writer)) throw new TypeError('Native mount writer unavailable');
      this.writer = writer;
      this.entryAddress = [...writer.address];
      this.parentWriter = mountRecordFor(this.outputOwner());
      this.expectedAddress = [...this.parentWriter.address];
    }
  }

  private outputOwner(): StageContext {
    return (this.context.branchId && this.context.parent) || this.context;
  }

  verify(phase: 'entry' | 'mapping' | 'write' | 'admission'): void {
    if (!this.declared) return;
    this.signal?.throwIfAborted();
    this.declared.verify();
    const writer = mountRecordFor(this.context);
    const parent = mountRecordFor(this.outputOwner());
    const expected = phase === 'entry' || phase === 'mapping' ? this.entryAddress! : this.expectedAddress!;
    if (
      writer !== this.writer ||
      !canObserveMountWriter(writer) ||
      !sameAddress(writer.address, expected) ||
      parent !== this.parentWriter ||
      !sameAddress(parent.address, this.expectedAddress!)
    )
      throw new TypeError('Native mount writer unavailable for this commit');
  }

  verifyContinuation(generation: symbol | undefined): void {
    this.verify('admission');
    const frame = stageRunFrameFor(this.context);
    if (
      !frame ||
      frame.retired ||
      !this.matches(frame, this.context.runtimeStageId) ||
      active.get(this.context) !== this ||
      (generation !== undefined && this.#landing?.generation !== generation)
    )
      unavailableMountSettlement();
  }

  get preparation(): MapperPreparation {
    return detachedMapperPreparation(this.context, this.declared && (() => this.verify('write')));
  }

  get prepareSettledScope() {
    return this.declared?.source === 'settled-scope' ? this.prepareScope : undefined;
  }

  private prepareScope(
    childReturn: unknown,
    runtime: SettledMapperRuntime,
    frame: RunFrame | undefined,
    settledRoot: Record<string, unknown>,
  ): SettledScopeMapping {
    // Native child settlement has already been checked. Select before looking at any explicit object.
    if (childReturn !== null && childReturn !== undefined) unavailableMountSettlement();
    const child = runtime.rootStageContext;
    const store = runtime.globalStore;
    const verify = () => {
      this.verifyContinuation(undefined);
      if (
        !frame ||
        frame.retired ||
        frame.legKey !== this.parent.legKey ||
        frame.runtime === this.parent.runtime ||
        runtime.runFrame !== frame ||
        runtime.rootStageContext !== child ||
        runtime.globalStore !== store ||
        mountRecordFor(child).state !== store
      )
        unavailableMountSettlement();
    };
    verify();
    const mapping = prepareSettledMapper(this.context, child, settledRoot, verify);
    this.verifyPreparedSources = mapping.verifySources;
    return mapping;
  }

  private matches(frame: RunFrame, occurrence: string): boolean {
    return (
      frame.runtime === this.parent.runtime && frame.legKey === this.parent.legKey && occurrence === this.occurrence
    );
  }

  alreadyLanded(frame: RunFrame, occurrence: string): boolean {
    return this.#landing !== undefined && this.matches(frame, occurrence);
  }

  commit(): void {
    commitNativeMount(this.context, this);
  }

  childSettled(child: { getBreakState(): { shouldBreak: boolean } } | undefined): boolean {
    if (!child || child.getBreakState().shouldBreak) return false;
    this.verify('mapping');
    return true;
  }

  write(record: RecordFrame, stamp: MountStamp): void {
    if (this.#yielded || this.#landing || !canObserveMountWriter(record)) {
      throw new TypeError('Native mount writer unavailable for this commit');
    }
    this.verify('write');
    if (this.writer && record !== this.writer) throw new TypeError('Native mount writer unavailable for this commit');
    this.verifyPreparedSources?.();
    const address = [...record.address];
    const observation = record.observeCommit();
    try {
      observation.commit(stamp);
    } finally {
      const landing = observation.take();
      observation.dispose();
      if (landing?.kind === 'landed') this.#landing = { generation: landing.generation, address, record };
    }
  }

  settle(stopped: boolean): void {
    this.#yielded = !stopped && this.signal?.aborted !== true;
  }

  take(frame: RunFrame, occurrence: string): symbol | undefined {
    const landing = this.#landing;
    if (
      !this.#yielded ||
      this.#claimed ||
      frame.retired ||
      this.signal?.aborted ||
      !landing ||
      !this.matches(frame, occurrence)
    )
      return undefined;
    this.verify('admission');
    if (!sameAddress(landing.record.address, landing.address)) return undefined;
    this.#claimed = true;
    return landing.generation;
  }
}

function sameAddress(actual: readonly string[], expected: readonly string[]): boolean {
  return actual.length === expected.length && expected.every((segment, index) => segment === actual[index]);
}
