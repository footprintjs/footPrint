import { type SuccessorPlan, declareMountSuccessor } from './declaredMountSuccessor.js';
import {
  type MountGraph,
  type MountNode,
  hasMountSettlementClaim,
  unavailableMountSettlement,
} from './nativeMountPort.js';

type Offered = { authored?: MountNode; predecessor?: MountNode };
type Finalized = {
  options: object;
  plan: SuccessorPlan;
};
export interface MountedDeclaration {
  readonly options: object;
  open(verifyOwner: () => void, claim: () => void): MountNode;
  verify(): void;
}

/** The builder and resolver supply native objects. The public options carry only an opaque claim. */
export function createDeclaredMounts() {
  const offers = new WeakMap<object, Offered>();
  const pending = new WeakMap<object, Set<MountNode>>();
  const finalized = new WeakMap<MountNode, Finalized>();
  const byChart = new WeakMap<MountGraph, ReadonlyMap<MountNode, Finalized>>();
  const byRoot = new WeakMap<MountNode, ReadonlyMap<MountNode, Finalized>>();
  const resolved = new WeakMap<MountNode, MountedDeclaration>();
  const indices = new WeakMap<MountNode, MountNode>();

  function declare(builder: object, node: MountNode, predecessor: MountNode) {
    const options = own(node, 'subflowMountOptions');
    if (!hasMountSettlementClaim(options)) return;
    const offer = options && offers.get(options);
    if (!offer || offer.authored) unavailableMountSettlement();
    offer.authored = node;
    offer.predecessor = predecessor;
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
      const offered = options && offers.get(options);
      if (!options || offered?.authored !== node || !offered.predecessor || !next) unavailableMountSettlement();
      const published = finalized.get(node);
      if (published) published.plan.verify(graph, true);
      const plan = published?.plan ?? declareMountSuccessor(graph.root, offered.predecessor, node, next, graph);
      plans.set(node, { options, plan });
    }
    for (const [node, binding] of plans) {
      finalized.set(node, binding);
      for (const [authored, view] of binding.plan.index) indices.set(authored, view);
    }
    byChart.set(graph, plans);
    byRoot.set(graph.root, plans);
  }

  function resolve(authored: MountNode, node: MountNode, graph: MountGraph) {
    const binding = finalized.get(authored);
    if (!binding) return;
    resolved.set(node, {
      options: binding.options,
      open: (verifyOwner, claim) => binding.plan.open(graph, verifyOwner, claim),
      verify: () => binding.plan.verify(graph),
    });
  }

  return {
    offer(options: object) {
      offers.set(options, {});
    },
    declare,
    finalize,
    resolve,
    prepare(graph: MountGraph, stored?: boolean) {
      const mounts = byChart.get(graph) ?? byRoot.get(graph.root);
      if (!mounts) return;
      if (stored) unavailableMountSettlement();
      for (const { plan } of mounts.values()) plan.verify(graph, true);
    },
    index(node: MountNode) {
      return indices.get(node);
    },
    isMount(node: MountNode) {
      return finalized.has(node);
    },
    guardMount(node: MountNode, graph: MountGraph) {
      finalized.get(node)?.plan.verify(graph);
    },
    select(node: MountNode): MountedDeclaration | undefined {
      const declaration = resolved.get(node);
      if (!declaration && hasMountSettlementClaim(own(node, 'subflowMountOptions'))) unavailableMountSettlement();
      return declaration;
    },
  };
}

function own<T extends object, K extends keyof T>(target: T, key: K): T[K] | undefined {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  if (descriptor && !Object.hasOwn(descriptor, 'value')) unavailableMountSettlement();
  return descriptor?.value as T[K] | undefined;
}
