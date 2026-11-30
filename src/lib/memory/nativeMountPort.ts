import type { RecordFrame } from 'foottrace/write';

import type { MapperTaint } from './redaction.js';
import type { RunFrame } from './RunFrame.js';
import type { StageContext } from './StageContext.js';

export type MountStamp = Parameters<RecordFrame['commit']>[0];

export interface MapperPreparation {
  readonly parentSlots?: MapperSlotLookup;
  read(value: unknown): unknown;
  fallback(target: object, key: string | symbol, receiver: unknown): unknown;
  view(scope: object, keys: MapperOutputView['keys'], own: object, read: MapperOutputView['read']): void;
  observe(taint: MapperTaint | undefined): void;
  finish<T>(value: T, taint?: MapperTaint): T;
}

export interface MapperSlotLookup {
  own(key: string): PropertyDescriptor | undefined;
  read(key: string, track: () => unknown): unknown;
  keys(): string[];
  refuse(): never;
}

export interface SettledMapperRuntime {
  readonly runFrame?: RunFrame;
  readonly rootStageContext: StageContext;
  readonly globalStore: Pick<RecordFrame['state'], 'getState'>;
}

export interface SettledScopeMapping {
  readonly preparation: MapperPreparation;
  verifySources(): void;
  childView(noteRead?: (key: string, value: unknown) => void): Record<string, unknown>;
  close(): void;
}

export interface MapperOutputView {
  keys(): (string | symbol)[];
  own: object;
  read(key: string): unknown;
}

interface MountedSettlement {
  readonly preparation: MapperPreparation;
  prepareSettledScope?: (
    childReturn: unknown,
    runtime: SettledMapperRuntime,
    frame: RunFrame | undefined,
    settledRoot: Record<string, unknown>,
  ) => SettledScopeMapping;
  commit(): void;
  childSettled(child: { getBreakState(): { shouldBreak: boolean } } | undefined): boolean;
  settle(stopped: boolean): void;
}

export type MountSuccessor = (node: MountNode, overlay: object | undefined) => object;

export interface MountNode {
  id: string;
  name: string;
  branchId?: string;
  children?: readonly MountNode[];
  nextNodeSelector?: object;
  subflowId?: string;
  subflowName?: string;
  subflowDef?: object;
  subflowResolver?: object;
  resumeFn?: object;
  subflowMountOptions?: { inputMapper?: object; outputMapper?: object; propagateBreak?: boolean };
  next?: MountNode;
  fn?: object;
  deciderFn?: boolean;
  selectorFn?: boolean;
  isSubflowRoot?: boolean;
  isLoopRef?: boolean;
  isDynamicParallel?: boolean;
  parallelForEach?: object;
}

export interface MountGraph {
  root: MountNode;
  stageMap: ReadonlyMap<string, unknown>;
  subflows?: Readonly<Record<string, EagerDefinition>>;
}

interface EagerDefinition {
  root: MountNode;
}

export interface BoundEagerMount extends EagerDefinition {
  stageMap: ReadonlyMap<string, unknown>;
  subflows: Readonly<Record<string, EagerDefinition>>;
}

export type CompilerCallable = (...args: never[]) => unknown;

export interface CompilerSource {
  stages: readonly (readonly [string, CompilerCallable])[];
  definitions: readonly (readonly [string, EagerDefinition])[];
}

export interface CompilerBorrow {
  root: MountNode;
  read(): CompilerSource;
  copied(original: MountNode, copy: MountNode): void;
}

export interface NativeStageCompiler {
  assertOpen(): void;
  build<Graph extends MountGraph>(assemble: (prepare: (graph: MountGraph) => void) => Graph): Graph;
  mount(source: MountGraph, place: (borrowed: CompilerBorrow) => void): void;
  deferTerminal(register: () => void): boolean;
}

export interface NativeMountPort {
  compiler(builder: object): NativeStageCompiler | undefined;
  compilerBranch(branch: object, builder?: object): boolean;
  declare(builder: object, node: MountNode, predecessor?: MountNode): void;
  registerEagerBranch(
    builder: object,
    node: MountNode,
    stageMap: MountGraph['stageMap'],
    definitions: ReadonlyMap<string, EagerDefinition>,
    fresh: boolean,
  ): void;
  finalize(builder: object, graph: MountGraph): void;
  prepare(graph: MountGraph, stored?: boolean): void;
  index(node: MountNode): MountNode | undefined;
  route(node: MountNode, context: StageContext): void;
  enter(node: MountNode, context: StageContext, graph: MountGraph, overlay: object | undefined): void;
  choose(node: MountNode, key: string): MountNode | undefined;
  loop(node: MountNode, edge: unknown): MountNode | undefined;
  checked(node: MountNode): boolean;
  snapshotSource(store: object, state: object): void;
  exposeSnapshotState(state: object): void;
  exposeLiveStore(store: object): void;
  resolve(authored: MountNode, resolved: MountNode, graph: MountGraph): void;
  eagerRoot(node: MountNode, inBoundChild: boolean): MountNode | undefined;
  openEager(
    node: MountNode,
    context: StageContext,
    signal: AbortSignal | undefined,
    resuming: boolean,
  ): BoundEagerMount | undefined;
  open(
    node: MountNode,
    context: StageContext,
    frame: RunFrame | undefined,
    signal: AbortSignal | undefined,
    resuming: boolean,
  ): MountedSettlement | undefined;
  writer(context: StageContext, record: RecordFrame): Pick<RecordFrame, 'commit'> | undefined;
  admit(
    node: MountNode,
    context: StageContext,
    signal: AbortSignal | undefined,
  ): MountNode | MountSuccessor | undefined;
}

// The symbol identifies an offered mode across package instances. The registration owns authority.
export const mountSettlementClaim = Symbol.for('footprintjs.mount-settlement');
export const terminalMountClaim = Symbol.for('footprintjs.s5-terminal-mount');
const stageCompilerClaim = Symbol.for('footprintjs.s5-stage-compiler-builder');

export function markCompilerReceiver(receiver: object): void {
  Object.defineProperty(receiver, stageCompilerClaim, { value: true });
}

export function stageCompilerFor(builder: object): NativeStageCompiler | undefined {
  const compiler = nativeMountPort.compiler?.(builder);
  refuseForeignCompilerReceiver(builder, compiler);
  return compiler;
}

export function assertCompilerBranch(branch: object): void {
  refuseForeignCompilerReceiver(branch, nativeMountPort.compilerBranch?.(branch));
}

function refuseForeignCompilerReceiver(receiver: object, admitted: boolean | NativeStageCompiler | undefined): void {
  const marked = receiver as { [stageCompilerClaim]?: true };
  if (!admitted && marked[stageCompilerClaim] === true) unavailableMountSettlement();
}

export function hasMountSettlementClaim(options: object | undefined): boolean {
  return options !== undefined && Reflect.has(options, mountSettlementClaim);
}

export function unavailableMountSettlement(): never {
  throw new TypeError('Native mount settlement declaration unavailable');
}

// Before the opt-in installs its port, only the foreign-claim check is needed.
export let nativeMountPort: Pick<NativeMountPort, 'open'> & Partial<NativeMountPort> = {
  open({ subflowMountOptions }) {
    if (
      hasMountSettlementClaim(subflowMountOptions) ||
      (subflowMountOptions && Reflect.has(subflowMountOptions, terminalMountClaim))
    )
      unavailableMountSettlement();
    return undefined;
  },
};

/** Remember the source at selection, before a served snapshot can invoke other observers. */
export function mountSnapshotState(store: SettledMapperRuntime['globalStore']): Record<string, unknown> {
  const state = store.getState();
  nativeMountPort.snapshotSource?.(store, state);
  return state;
}

export function installNativeMountPort(port: NativeMountPort): void {
  nativeMountPort = port;
}
