import { type MountGraph, type MountNode, unavailableMountSettlement } from './nativeMountPort.js';

export interface AuthoredNode {
  readonly source: MountNode;
  readonly fields: MountNode;
  verify(): void;
}

export function checkedNode(source: MountNode): AuthoredNode {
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

const mapGet = Map.prototype.get;

export function callable(node: AuthoredNode, graph: MountGraph): object {
  const { id, name, fn } = node.fields;
  if (typeof fn === 'function') return fn;
  const map = graph.stageMap;
  if (
    Object.getPrototypeOf(map) !== Map.prototype ||
    Object.hasOwn(map, 'get') ||
    Object.getOwnPropertyDescriptor(Map.prototype, 'get')?.value !== mapGet
  )
    unavailableMountSettlement();
  const byId = mapGet.call(map, id) as unknown;
  const selected = byId === undefined ? (mapGet.call(map, name) as unknown) : byId;
  if (typeof selected !== 'function') unavailableMountSettlement();
  return selected;
}

export function safeView(values: MountNode, overlay: Partial<MountNode>): MountNode {
  return Object.freeze(Object.assign(Object.create(null), values, overlay)) as MountNode;
}
