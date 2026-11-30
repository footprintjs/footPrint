import { terminalChoice } from './checkedTerminalMount.js';
import { type SuccessorPlan, declareMountSuccessor } from './declaredMountSuccessor.js';
import { type LegacyMountSuccessor, legacyMountSuccessor, ownMountField } from './legacyMountSuccessor.js';
import {
  type MountGraph,
  type MountNode,
  type MountSuccessor,
  hasMountSettlementClaim,
  unavailableMountSettlement,
} from './nativeMountPort.js';

type Offered = { authored?: MountNode; predecessor?: MountNode; checked?: true; source?: 'settled-scope' };
type Finalized = {
  options: object;
  plan: SuccessorPlan | LegacyMountSuccessor;
  source?: 'settled-scope';
};
export interface MountedDeclaration {
  readonly options: object;
  readonly source?: 'settled-scope';
  open(verifyOwner: () => void, claim: () => void): MountNode | MountSuccessor;
  verify(): void;
}

/** The builder and resolver supply native objects. The public options carry only an opaque claim. */
export function createDeclaredMounts() {
  const offers = new WeakMap<object, Offered>();
  const pending = new WeakMap<object, Set<MountNode>>();
  const finalized = new WeakMap<MountNode, Finalized>();
  const byChart = new WeakMap<MountGraph, ReadonlyMap<MountNode, Finalized>>();
  const resolved = new WeakMap<MountNode, MountedDeclaration>();
  const indices = new WeakMap<MountNode, MountNode>();

  function declare(builder: object, node: MountNode, predecessor?: MountNode) {
    const options = ownMountField(node, 'subflowMountOptions');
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
      const options = ownMountField(node, 'subflowMountOptions');
      const next = ownMountField(node, 'next');
      const offered = options && offers.get(options);
      if (!options || offered?.authored !== node || !next) unavailableMountSettlement();
      const predecessor = offered.predecessor;
      const terminal = terminalChoice(next);
      const checked = offered.checked || terminal || offered.source;
      if (checked && !predecessor) unavailableMountSettlement();
      const published = finalized.get(node);
      if (published) published.plan.verify(graph, true);
      const plan =
        published?.plan ??
        (checked && predecessor
          ? declareMountSuccessor(graph.root, predecessor, node, next, graph, terminal)
          : legacyMountSuccessor(node, next, graph));
      plans.set(node, { options, plan, source: offered.source });
    }
    for (const [node, binding] of plans) {
      finalized.set(node, binding);
      if (binding.plan.kind === 'checked')
        for (const [authored, view] of binding.plan.index) indices.set(authored, view);
    }
    byChart.set(graph, plans);
  }

  function resolve(authored: MountNode, node: MountNode, graph: MountGraph) {
    const binding = finalized.get(authored);
    if (!binding) return;
    resolved.set(node, {
      options: binding.options,
      source: binding.source,
      open: (verifyOwner, claim) => binding.plan.open(graph, verifyOwner, claim),
      verify: () => {
        if (ownMountField(authored, 'subflowMountOptions') !== binding.options) unavailableMountSettlement();
        binding.plan.verify(graph);
      },
    });
  }

  return {
    offer(options: object, source?: 'settled-scope') {
      offers.set(options, { source });
    },
    checked(options: object) {
      const offer = offers.get(options);
      if (!offer || offer.authored) unavailableMountSettlement();
      offer.checked = true;
    },
    declare,
    finalize,
    resolve,
    prepare(graph: MountGraph, stored?: boolean) {
      const mounts = byChart.get(graph);
      if (!mounts) return;
      for (const { plan } of mounts.values())
        if (plan.kind === 'checked') {
          if (stored) unavailableMountSettlement();
          plan.verify(graph, true);
        }
    },
    index(node: MountNode) {
      return indices.get(node);
    },
    isMount(node: MountNode) {
      const binding = finalized.get(node);
      return binding !== undefined && binding.plan.kind === 'checked';
    },
    guardMount(node: MountNode, graph: MountGraph) {
      const binding = finalized.get(node);
      if (binding && binding.plan.kind === 'checked') binding.plan.verify(graph);
    },
    select(node: MountNode): MountedDeclaration | undefined {
      const declaration = resolved.get(node);
      if (!declaration && hasMountSettlementClaim(ownMountField(node, 'subflowMountOptions')))
        unavailableMountSettlement();
      return declaration;
    },
  };
}
