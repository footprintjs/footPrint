import { type AuthoredNode, checkedNode } from './mountNodeDeclaration.js';
import {
  type CompilerCallable,
  type CompilerSource,
  type MountGraph,
  type MountNode,
  unavailableMountSettlement,
} from './nativeMountPort.js';

const mapForEach = Map.prototype.forEach;
const apply = Reflect.apply;

function data(source: object, key: PropertyKey): unknown {
  const slot = Object.getOwnPropertyDescriptor(source, key);
  if (slot && !Object.hasOwn(slot, 'value')) unavailableMountSettlement();
  return slot?.value as unknown;
}

function mapEntries(map: object): CompilerSource['stages'] {
  const entries: [string, CompilerCallable][] = [];
  // The native operation checks the receiver and visits its entries without borrowed property access.
  apply(mapForEach, map, [
    (value: unknown, key: unknown) => {
      if (typeof key !== 'string' || typeof value !== 'function') unavailableMountSettlement();
      entries.push([key, value as CompilerCallable]);
    },
  ]);
  return entries;
}

interface Placement {
  readonly authored: AuthoredNode;
  readonly children: readonly MountNode[];
}

export interface CompilerGraph {
  readonly root: MountNode;
  readonly nodes: ReadonlyMap<MountNode, Placement>;
  verify(): CompilerSource;
}

export function captureCompilerGraph(graph: MountGraph): CompilerGraph {
  const root = data(graph, 'root') as MountNode;
  const map = data(graph, 'stageMap');
  if (!root || !map || typeof map !== 'object') unavailableMountSettlement();
  const expected = mapEntries(map);
  const registry = data(graph, 'subflows');
  if (registry !== undefined && (!registry || typeof registry !== 'object')) unavailableMountSettlement();
  const definitions = registry
    ? Object.keys(registry).map((id) => {
        const entry = data(registry, id);
        if (!entry || typeof entry !== 'object') unavailableMountSettlement();
        const node = data(entry, 'root') as MountNode;
        if (!node) unavailableMountSettlement();
        return { id, entry, node };
      })
    : [];
  const nodes = new Map<MountNode, Placement>();
  const pending = [root, ...definitions.map(({ node }) => node)];
  for (const node of pending) {
    if (nodes.has(node)) continue;
    const authored = checkedNode(node);
    const fields = authored.fields;
    if (fields.subflowResolver || fields.subflowDef || fields.isDynamicParallel || fields.parallelForEach)
      unavailableMountSettlement();
    const children = [];
    const list = fields.children;
    if (list) {
      if (!Array.isArray(list) || Object.getPrototypeOf(list) !== Array.prototype) unavailableMountSettlement();
      for (let index = 0; index < list.length; index++) {
        const child = data(list, String(index)) as MountNode;
        if (!child) unavailableMountSettlement();
        children.push(child);
      }
    }
    nodes.set(node, { authored, children });
    if (fields.next) pending.push(fields.next);
    pending.push(...children);
  }
  return {
    root,
    nodes,
    verify() {
      if (data(graph, 'root') !== root || data(graph, 'stageMap') !== map || data(graph, 'subflows') !== registry)
        unavailableMountSettlement();
      const stages = mapEntries(map);
      if (stages.length !== expected.length) unavailableMountSettlement();
      for (const [index, [id, execute]] of expected.entries()) {
        if (stages[index][0] !== id || stages[index][1] !== execute) unavailableMountSettlement();
      }
      if (registry && Object.keys(registry).length !== definitions.length) unavailableMountSettlement();
      for (const { id, entry, node } of definitions) {
        if (!registry || data(registry, id) !== entry || data(entry, 'root') !== node) unavailableMountSettlement();
      }
      for (const { authored, children } of nodes.values()) {
        authored.verify();
        const list = authored.fields.children;
        if (!list) continue;
        if (list.length !== children.length || Object.getPrototypeOf(list) !== Array.prototype)
          unavailableMountSettlement();
        for (const [index, child] of children.entries()) {
          if (data(list, String(index)) !== child) unavailableMountSettlement();
        }
      }
      return { stages, definitions: definitions.map(({ id, node }) => [id, { root: node }]) };
    },
  };
}

export function verifyCompilerCopy(graph: CompilerGraph, source: MountNode, copy: MountNode): void {
  const placement = graph.nodes.get(source);
  if (!placement) unavailableMountSettlement();
  const { fn, resumeFn, next } = placement.authored.fields;
  if (data(copy, 'fn') !== fn || data(copy, 'resumeFn') !== resumeFn) unavailableMountSettlement();
  if (next) {
    const copied = data(copy, 'next') as MountNode;
    if (!copied) unavailableMountSettlement();
    verifyCompilerCopy(graph, next, copied);
  }
  const children = data(copy, 'children');
  if (!placement.children.length && children === undefined) return;
  if (!Array.isArray(children) || children.length !== placement.children.length) unavailableMountSettlement();
  for (const [index, child] of placement.children.entries()) {
    const copied = data(children, String(index)) as MountNode;
    if (!copied) unavailableMountSettlement();
    verifyCompilerCopy(graph, child, copied);
  }
}
