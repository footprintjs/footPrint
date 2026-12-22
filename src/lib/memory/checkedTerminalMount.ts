import { type AuthoredNode, callable, checkedNode, safeView } from './mountNodeDeclaration.js';
import {
  type BoundEagerMount,
  type MountGraph,
  type MountNode,
  type NativeMountPort,
  terminalMountClaim,
  unavailableMountSettlement,
} from './nativeMountPort.js';
import { copyRunComponentRoot } from './RunComponent.js';
import type { StageContext } from './StageContext.js';

type MountOptions = NonNullable<MountNode['subflowMountOptions']>;
type EagerRegistry = Parameters<NativeMountPort['registerEagerBranch']>[3];

interface SealedMount {
  readonly options: MountOptions;
  readonly bindings: BoundEagerMount;
  verify(graph: MountGraph): void;
}

type Admit = (context: StageContext) => void;

export interface TerminalChoice extends Omit<SealedMount, 'bindings'> {
  readonly index: number;
  readonly selected: AuthoredNode;
  readonly choices: readonly AuthoredNode[];
  issue(view: MountNode, verifyOwner: () => void): Admit;
}

interface TerminalVisit {
  readonly mount: SealedMount;
  take(context: StageContext, signal: AbortSignal | undefined, resuming: boolean): void;
}

const offers = new WeakSet<MountOptions>();
const plans = new WeakMap<MountNode, SealedMount>();
const nested = new WeakMap<MountNode, BoundEagerMount>();
const selectedVisits = new WeakMap<MountNode, TerminalVisit>();
const resolved = new WeakMap<MountNode, { bindings: BoundEagerMount; visit?: TerminalVisit }>();

function ownData(source: object, key: PropertyKey): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(source, key);
  if (descriptor && !Object.hasOwn(descriptor, 'value')) unavailableMountSettlement();
  return descriptor?.value as unknown;
}

function captureOptions(source: MountOptions) {
  const prototype = Object.getPrototypeOf(source);
  if (prototype !== Object.prototype && prototype !== null) unavailableMountSettlement();
  const entries = Reflect.ownKeys(source).map((key) => [key, ownData(source, key)] as const);
  const options = Object.freeze(Object.assign(Object.create(null), Object.fromEntries(entries))) as MountOptions;
  return {
    options,
    verify() {
      if (Object.getPrototypeOf(source) !== prototype || Reflect.ownKeys(source).length !== entries.length)
        unavailableMountSettlement();
      for (const [key, value] of entries)
        if (!Object.hasOwn(source, key) || !Object.is(ownData(source, key), value)) unavailableMountSettlement();
    },
  };
}

/** Capture the native prefixed entries while the builder still owns their registration. */
function captureBindings(id: string, stageMap: MountGraph['stageMap'], definitions: EagerRegistry) {
  const seenMounts = new Set<string>();
  const verify: ((graph: MountGraph) => void)[] = [];

  function captureDefinition(key: string): BoundEagerMount {
    if (seenMounts.has(key)) unavailableMountSettlement();
    seenMounts.add(key);
    const definition = definitions.get(key);
    if (!definition) unavailableMountSettlement();
    const root = ownData(definition, 'root');
    if (!root || typeof root !== 'object') unavailableMountSettlement();
    verify.push(({ subflows }) => {
      if (!subflows || ownData(subflows, key) !== definition || ownData(definition, 'root') !== root)
        unavailableMountSettlement();
    });

    const functions = new Map<string, object>();
    const subflows = Object.create(null) as Record<string, { root: MountNode }>;
    const seenIds = new Set<string>();

    function captureNode(source: MountNode): MountNode {
      const entry = checkedNode(source);
      const fields = entry.fields;
      if (
        seenIds.has(fields.id) ||
        fields.children ||
        fields.deciderFn ||
        fields.selectorFn ||
        fields.nextNodeSelector ||
        fields.subflowResolver ||
        fields.subflowDef ||
        fields.isLoopRef ||
        fields.isDynamicParallel ||
        fields.parallelForEach ||
        fields.resumeFn
      )
        unavailableMountSettlement();
      seenIds.add(fields.id);
      verify.push(entry.verify);
      const options = fields.subflowMountOptions && captureOptions(fields.subflowMountOptions);
      if (options) verify.push(options.verify);

      const next = fields.next && captureNode(fields.next);
      const execute = fields.isSubflowRoot ? undefined : callable(entry, { root: source, stageMap });
      // Use the admitted callable at dispatch even if the child’s runtime stage map changes.
      const mount = safeView(fields, { next, fn: execute, subflowMountOptions: options?.options });
      copyRunComponentRoot(source, mount);
      if (fields.isSubflowRoot) {
        const nestedId = fields.subflowId;
        if (!nestedId || !nestedId.startsWith(key + '/') || fields.fn) unavailableMountSettlement();
        const binding = captureDefinition(nestedId);
        nested.set(mount, binding);
        subflows[nestedId] = { root: binding.root };
      } else if (execute) {
        functions.set(fields.id, execute);
        verify.push((graph) => {
          if (callable(entry, graph) !== execute) unavailableMountSettlement();
        });
      }
      return mount;
    }

    const boundRoot = captureNode(root as MountNode);
    if (boundRoot.isSubflowRoot) unavailableMountSettlement();
    return { root: boundRoot, stageMap: functions, subflows: Object.freeze(subflows) };
  }

  const bindings = captureDefinition(id);
  return {
    bindings,
    verify(graph: MountGraph) {
      for (const check of verify) check(graph);
    },
  };
}

export function offerTerminalMount(options: MountOptions): void {
  offers.add(options);
}

export function terminalChoice(next: MountNode): TerminalChoice | undefined {
  const slot = Object.getOwnPropertyDescriptor(next, 'children');
  const children: unknown = slot?.value;
  if (!Array.isArray(children)) return;
  const sources = Array.from(
    { length: children.length },
    (_, index) => Object.getOwnPropertyDescriptor(children, String(index))?.value as MountNode | undefined,
  );
  const index = sources.findIndex((source) => source && plans.has(source));
  if (index < 0) return;

  const choices = sources.map((source) => {
    if (!source) unavailableMountSettlement();
    return checkedNode(source);
  });
  const selected = choices[index];
  const mount = plans.get(selected.source);
  if (!mount) unavailableMountSettlement();
  const keys = choices.map(({ fields }) => fields.branchId ?? fields.id);
  if (keys[index] !== 'final' || new Set(keys).size !== keys.length) unavailableMountSettlement();

  return {
    index,
    choices,
    selected,
    options: mount.options,
    verify(graph) {
      if (children.length !== choices.length || Object.getPrototypeOf(children) !== Array.prototype)
        unavailableMountSettlement();
      for (const [position, choice] of choices.entries()) {
        if (ownData(children, String(position)) !== choice.source) unavailableMountSettlement();
        choice.verify();
      }
      mount.verify(graph);
    },
    issue(view, verifyEntry) {
      let admittedContext: StageContext | undefined;
      selectedVisits.set(view, {
        mount,
        take(context, signal, resuming) {
          const owner = admittedContext;
          admittedContext = undefined;
          if (owner !== context || resuming) unavailableMountSettlement();
          signal?.throwIfAborted();
          verifyEntry();
        },
      });
      return (context) => {
        admittedContext = context;
      };
    },
  };
}

function hasTerminalClaim(node: MountNode): boolean {
  const options = Object.getOwnPropertyDescriptor(node, 'subflowMountOptions')?.value as MountOptions | undefined;
  return !!options && Object.getOwnPropertyDescriptor(options, terminalMountClaim) !== undefined;
}

export const terminalMounts: Pick<NativeMountPort, 'registerEagerBranch' | 'eagerRoot'> & {
  openEager(
    node: MountNode,
    context: StageContext,
    signal: AbortSignal | undefined,
    resuming: boolean,
  ): BoundEagerMount | undefined;
  resolve(authored: MountNode, node: MountNode): void;
} = {
  registerEagerBranch(_builder, node, stageMap, definitions, fresh) {
    const options = node.subflowMountOptions;
    if (!options || !offers.has(options)) return;
    if (
      !fresh ||
      node.branchId !== 'final' ||
      !node.subflowId ||
      !node.isSubflowRoot ||
      node.next ||
      node.children ||
      node.fn ||
      node.subflowResolver ||
      typeof options.inputMapper !== 'function' ||
      typeof options.outputMapper !== 'function' ||
      options.propagateBreak !== true ||
      options.catchError
    )
      unavailableMountSettlement();
    const authored = checkedNode(node);
    const binding = captureBindings(node.subflowId, stageMap, definitions);
    plans.set(node, {
      options,
      bindings: binding.bindings,
      verify(graph) {
        authored.verify();
        binding.verify(graph);
      },
    });
  },
  eagerRoot(node, inBoundChild) {
    const root = selectedVisits.get(node)?.mount.bindings.root ?? nested.get(node)?.root;
    if (!root && (inBoundChild || hasTerminalClaim(node))) unavailableMountSettlement();
    return root;
  },
  resolve(authored, node) {
    const visit = selectedVisits.get(authored);
    const bindings = visit?.mount.bindings ?? nested.get(authored);
    if (bindings) resolved.set(node, { bindings, visit });
  },
  openEager(node, context, signal, resuming) {
    const dispatch = resolved.get(node);
    if (!dispatch) {
      if (hasTerminalClaim(node)) unavailableMountSettlement();
      return;
    }
    resolved.delete(node);
    dispatch.visit?.take(context, signal, resuming);
    return dispatch.bindings;
  },
};
