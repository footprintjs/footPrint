import {
  type MountGraph,
  type MountNode,
  hasMountSettlementClaim,
  unavailableMountSettlement,
} from './nativeMountPort.js';

type Offered = { authored?: MountNode };
type Finalized = {
  root: MountNode;
  options: object;
  next: MountNode;
  fn: object;
  decider: boolean | undefined;
};
export interface MountedDeclaration {
  readonly options: object;
  readonly next: MountNode;
  readonly fn: object;
  verify(): void;
}

/** The builder and resolver supply native objects. The public options carry only an opaque claim. */
export function createDeclaredMounts() {
  const offers = new WeakMap<object, Offered>();
  const pending = new WeakMap<object, Set<MountNode>>();
  const finalized = new WeakMap<MountNode, Finalized>();
  const resolved = new WeakMap<MountNode, MountedDeclaration>();

  function declare(builder: object, node: MountNode) {
    const options = own(node, 'subflowMountOptions');
    if (!hasMountSettlementClaim(options)) return;
    const offer = options && offers.get(options);
    if (!offer || offer.authored) unavailableMountSettlement();
    offer.authored = node;
    let mounts = pending.get(builder);
    if (!mounts) pending.set(builder, (mounts = new Set()));
    mounts.add(node);
  }

  function finalize(builder: object, graph: MountGraph) {
    const mounts = pending.get(builder);
    if (!mounts) return;
    const plans = new Map<MountNode, Finalized>();
    for (const node of mounts) {
      const options = own(node, 'subflowMountOptions');
      const next = own(node, 'next');
      const decider = next && own(next, 'deciderFn');
      const fn = next && stageFunction(next, graph.stageMap);
      if (!options || offers.get(options)?.authored !== node || !next || !fn || unsupportedSuccessor(next))
        unavailableMountSettlement();
      const published = finalized.get(node);
      if (published) verify(node, graph, published);
      else plans.set(node, { root: graph.root, options, next, fn, decider });
    }
    for (const [node, plan] of plans) finalized.set(node, plan);
  }

  function resolve(authored: MountNode, node: MountNode, graph: MountGraph) {
    const binding = finalized.get(authored);
    if (!binding) return;
    resolved.set(node, { ...binding, verify: () => verify(authored, graph, binding) });
  }

  return {
    offer(options: object) {
      offers.set(options, {});
    },
    declare,
    finalize,
    resolve,
    select(node: MountNode): MountedDeclaration | undefined {
      const declaration = resolved.get(node);
      if (!declaration && hasMountSettlementClaim(own(node, 'subflowMountOptions'))) unavailableMountSettlement();
      return declaration;
    },
  };
}

function verify(node: MountNode, graph: MountGraph, expected: Finalized): void {
  const { root, options, next, fn, decider } = expected;
  if (
    graph.root !== root ||
    own(node, 'subflowMountOptions') !== options ||
    own(node, 'next') !== next ||
    stageFunction(next, graph.stageMap) !== fn ||
    own(next, 'deciderFn') !== decider ||
    unsupportedSuccessor(next)
  )
    unavailableMountSettlement();
}

// The traverser also consults inherited values. The declared path accepts only own dispatch data.
const dispatchKeys = [
  'fn',
  'deciderFn',
  'selectorFn',
  'isLoopRef',
  'isSubflowRoot',
  'subflowId',
  'subflowResolver',
  'isDynamicParallel',
  'parallelForEach',
  'children',
  'nextNodeSelector',
];

function unsupportedSuccessor(node: MountNode): boolean {
  if (dispatchKeys.some((key) => !Object.hasOwn(node, key) && Reflect.has(node, key))) return true;
  return Boolean(
    own(node, 'selectorFn') ||
      own(node, 'isSubflowRoot') ||
      own(node, 'isLoopRef') ||
      own(node, 'isDynamicParallel') ||
      own(node, 'parallelForEach'),
  );
}

function own<T extends object, K extends keyof T>(target: T, key: K): T[K] | undefined {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  if (descriptor && !Object.hasOwn(descriptor, 'value')) unavailableMountSettlement();
  return descriptor?.value as T[K] | undefined;
}

function stageFunction(node: MountNode, stageMap: ReadonlyMap<string, unknown>): object | undefined {
  const explicit = own(node, 'fn');
  if (typeof explicit === 'function') return explicit;
  const byId = stageMap.get(own(node, 'id')!);
  const mapped = byId === undefined ? stageMap.get(own(node, 'name')!) : byId;
  return typeof mapped === 'function' ? mapped : undefined;
}
