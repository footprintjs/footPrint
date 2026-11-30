import { type MountGraph, type MountNode, unavailableMountSettlement } from './nativeMountPort.js';
import { copyRunComponentRoot } from './RunComponent.js';

interface AuthoredNode {
  readonly source: MountNode;
  readonly fields: MountNode;
  verify(): void;
}

function checkedNode(source: MountNode): AuthoredNode {
  if (Object.getPrototypeOf(source) !== Object.prototype && Object.getPrototypeOf(source) !== null)
    unavailableMountSettlement();
  const fields = Object.create(null) as MountNode;
  for (const key of Reflect.ownKeys(source)) {
    const slot = Object.getOwnPropertyDescriptor(source, key);
    if (!slot || !Object.hasOwn(slot, 'value')) unavailableMountSettlement();
    Reflect.set(fields, key, slot.value);
  }
  if (typeof fields.id !== 'string' || typeof fields.name !== 'string') unavailableMountSettlement();
  Object.freeze(fields);
  return {
    source,
    fields,
    verify() {
      const prototype = Object.getPrototypeOf(source);
      const keys = Reflect.ownKeys(fields);
      if ((prototype !== Object.prototype && prototype !== null) || Reflect.ownKeys(source).length !== keys.length)
        unavailableMountSettlement();
      for (const key of keys) {
        const slot = Object.getOwnPropertyDescriptor(source, key);
        if (!slot || !Object.hasOwn(slot, 'value') || !Object.is(slot.value, Reflect.get(fields, key)))
          unavailableMountSettlement();
      }
    },
  };
}

function callable(node: AuthoredNode, graph: MountGraph): object {
  const { id, name, fn } = node.fields;
  const byId = graph.stageMap.get(id);
  const selected = typeof fn === 'function' ? fn : byId === undefined ? graph.stageMap.get(name) : byId;
  if (typeof selected !== 'function') unavailableMountSettlement();
  return selected;
}

function supported(node: MountNode): void {
  if (
    node.isSubflowRoot ||
    node.subflowId ||
    node.subflowResolver ||
    node.isLoopRef ||
    node.selectorFn ||
    node.nextNodeSelector ||
    node.isDynamicParallel ||
    node.parallelForEach ||
    node.resumeFn
  )
    unavailableMountSettlement();
}

function safeView(values: MountNode, overlay: Partial<MountNode>): MountNode {
  return Object.freeze(Object.assign(Object.create(null), values, overlay)) as MountNode;
}

interface Entry {
  readonly authored: AuthoredNode;
  readonly execute: object;
}

interface Choice extends Entry {
  readonly index: number;
  readonly key: string;
  readonly loop?: AuthoredNode;
}

function choiceAt(list: readonly MountNode[], index: number): MountNode {
  const slot = Object.getOwnPropertyDescriptor(list, String(index));
  if (!slot || !Object.hasOwn(slot, 'value') || !slot.value) unavailableMountSettlement();
  return slot.value as MountNode;
}

function getChoices(node: MountNode, graph: MountGraph, mount: MountNode): readonly Choice[] {
  const children = node.children;
  if (node.next !== undefined) unavailableMountSettlement();
  if (!node.deciderFn) {
    if (children !== undefined) unavailableMountSettlement();
    return [];
  }
  if (!Array.isArray(children) || children.length !== 2 || Object.getPrototypeOf(children) !== Array.prototype)
    unavailableMountSettlement();
  const choices = [0, 1].map((index): Choice => {
    const authored = checkedNode(choiceAt(children, index));
    const fields = authored.fields;
    supported(fields);
    if (fields.children !== undefined || fields.deciderFn) unavailableMountSettlement();
    const key = fields.branchId ?? fields.id;
    if (key === 'continue') {
      if (!fields.next) unavailableMountSettlement();
      const loop = checkedNode(fields.next);
      if (
        loop.fields.isLoopRef !== true ||
        loop.fields.id !== mount.id ||
        loop.fields.fn ||
        loop.fields.next ||
        loop.fields.children
      )
        unavailableMountSettlement();
      return { authored, execute: callable(authored, graph), index, key, loop };
    }
    if (key !== 'final' || fields.next !== undefined) unavailableMountSettlement();
    return { authored, execute: callable(authored, graph), index, key };
  });
  if (choices[0].key === choices[1].key) unavailableMountSettlement();
  return choices;
}

export interface SuccessorPlan {
  readonly kind: 'checked';
  verify(graph: MountGraph, allChoices?: boolean): void;
  index: ReadonlyMap<MountNode, MountNode>;
  open(current: MountGraph, verifyOwner: () => void, claim: () => void): MountNode;
}

interface Visit {
  enter(overlay: object | undefined): void;
  select?(key: string): MountNode;
  loop?(edge: unknown): MountNode;
}

const visits = new WeakMap<MountNode, Visit>();

export function enterCheckedMountNode(node: MountNode, overlay: object | undefined): void {
  visits.get(node)?.enter(overlay);
}

export function chooseCheckedMountBranch(node: MountNode, key: string): MountNode | undefined {
  return visits.get(node)?.select?.(key);
}

export function checkedMountLoopTarget(node: MountNode, edge: unknown): MountNode | undefined {
  return visits.get(node)?.loop?.(edge);
}

export function isCheckedMountExecution(node: MountNode): boolean {
  return visits.has(node);
}

export function declareMountSuccessor(
  root: MountNode,
  predecessor: MountNode,
  mount: MountNode,
  next: MountNode,
  graph: MountGraph,
): SuccessorPlan {
  const mountEntry = checkedNode(mount);
  const entry = checkedNode(next);
  const selected = entry.fields;
  const execute = callable(entry, graph);
  supported(selected);
  const choices = getChoices(selected, graph, mountEntry.fields);
  const childList = selected.children;
  const nodes = [mountEntry, entry, ...choices.flatMap(({ authored, loop }) => (loop ? [authored, loop] : [authored]))];
  const index = new Map(nodes.map(({ source, fields }) => [source, fields]));
  if (childList)
    index.set(next, safeView(selected, { children: Object.freeze(choices.map((choice) => choice.authored.source)) }));

  function verifyChoice(choice: Choice, current: MountGraph): void {
    if (
      !childList ||
      childList.length !== choices.length ||
      choiceAt(childList, choice.index) !== choice.authored.source
    )
      unavailableMountSettlement();
    choice.authored.verify();
    choice.loop?.verify();
    if (callable(choice.authored, current) !== choice.execute) unavailableMountSettlement();
  }

  function verify(current: MountGraph, allChoices = false): void {
    mountEntry.verify();
    entry.verify();
    const placement = Object.getOwnPropertyDescriptor(predecessor, 'next');
    if (current.root !== root || placement?.value !== mount || callable(entry, current) !== execute)
      unavailableMountSettlement();
    if (allChoices) for (const choice of choices) verifyChoice(choice, current);
  }

  return {
    kind: 'checked',
    verify,
    index,
    open(current, verifyOwner, claim) {
      let entered = false;
      let selectedBranch = false;
      const view = safeView(selected, {
        fn: execute,
        children: childList ? Object.freeze(choices.map((choice) => choice.authored.fields)) : undefined,
      });
      copyRunComponentRoot(entry.source, view);
      visits.set(view, {
        enter(overlay) {
          if (entered || overlay) unavailableMountSettlement();
          verifyOwner();
          claim();
          entered = true;
        },
        ...(childList && {
          select(key: string) {
            if (!entered || selectedBranch) unavailableMountSettlement();
            const choice = choices.find((branch) => branch.key === key);
            if (!choice) unavailableMountSettlement();
            verifyOwner();
            verifyChoice(choice, current);
            selectedBranch = true;
            const edge = choice.loop?.fields;
            const branch = safeView(choice.authored.fields, { fn: choice.execute, next: edge });
            copyRunComponentRoot(choice.authored.source, branch);
            let branchEntered = false;
            let loopClaimed = false;
            visits.set(branch, {
              enter(overlay) {
                if (branchEntered || overlay) unavailableMountSettlement();
                verifyOwner();
                verifyChoice(choice, current);
                branchEntered = true;
              },
              ...(edge && {
                loop(actual: unknown) {
                  if (!branchEntered || loopClaimed || actual !== edge) unavailableMountSettlement();
                  verifyOwner();
                  verifyChoice(choice, current);
                  loopClaimed = true;
                  return mount;
                },
              }),
            });
            return branch;
          },
        }),
      });
      return view;
    },
  };
}
