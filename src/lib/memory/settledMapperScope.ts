import { SharedMemory } from 'foottrace/write';

import { detachedMapperPreparation } from './detachedMapperPreparation.js';
import type { MapperSlotLookup, SettledScopeMapping } from './nativeMountPort.js';
import { type StageContext, mountRecordFor, observeOwnedContext } from './StageContext.js';

const nativeState = SharedMemory.prototype.getState;
// Get the native proxy check without adding a Node import to the ordinary or optional browser entry.
const host = globalThis as {
  process?: { getBuiltinModule?(name: 'node:util'): { types: { isProxy(value: object): boolean } } };
};
const isProxy = host.process?.getBuiltinModule?.('node:util')?.types.isProxy;

function refuse(): never {
  throw new TypeError('Native mount preparation value is unavailable or unsupported');
}

function verifyObject(value: object): void {
  if (!isProxy || isProxy(value)) refuse();
}

function slotSource(context: StageContext, expectedRoot?: Record<string, unknown>) {
  if (observeOwnedContext(context) === undefined) refuse();
  const record = mountRecordFor(context);
  verifyObject(record.state);
  if (Object.getPrototypeOf(record.state) !== SharedMemory.prototype) refuse();
  const store = record.state;
  const root = nativeState.call(store);
  if (expectedRoot && root !== expectedRoot) refuse();
  let observed = false;

  const verify = () => {
    // The live committed object is the writer's generation. Never consult a recorder or published snapshot.
    if (
      observeOwnedContext(context) !== true ||
      mountRecordFor(context) !== record ||
      record.state !== store ||
      nativeState.call(store) !== root
    )
      refuse();
    verifyObject(root);
    const prototype = Object.getPrototypeOf(root);
    if (prototype !== Object.prototype && prototype !== null) refuse();
  };
  const descriptor = (key: string) => {
    const field = Object.getOwnPropertyDescriptor(root, key);
    if (field ? !field.enumerable || !Object.hasOwn(field, 'value') : Reflect.has(root, key)) refuse();
    return field;
  };
  return {
    own(key: string) {
      observed = true;
      verify();
      return descriptor(key);
    },
    keys() {
      observed = true;
      verify();
      const keys = Object.keys(root);
      // Reporting an own name also supplies membership evidence. Use the same
      // descriptor proof as a named lookup before giving the mapper any names.
      for (const key of keys) descriptor(key);
      return keys;
    },
    verifyObserved() {
      if (observed) verify();
    },
  };
}

export function prepareSettledMapper(
  parentContext: StageContext,
  childContext: StageContext,
  settledRoot: Record<string, unknown>,
  verifyMount: () => void,
): SettledScopeMapping {
  const parent = slotSource(parentContext);
  const child = slotSource(childContext, settledRoot);
  let open = true;
  const verified = <T>(operation: () => T): T =>
    preparation.guard(() => {
      if (!open) refuse();
      verifyMount();
      return operation();
    });
  const parentSlots: MapperSlotLookup = {
    own: (key) => verified(() => parent.own(key)),
    keys: () => verified(parent.keys),
    refuse: () => preparation.guard(refuse),
    read: (key, track) =>
      verified(() => {
        const field = parent.own(key);
        if (!field) return undefined;
        preparation.read(field.value);
        const value = track();
        parent.verifyObserved();
        if (!Object.is(value, field.value)) refuse();
        return value;
      }),
  };
  const preparation = detachedMapperPreparation(
    parentContext,
    () => {
      verifyMount();
      parent.verifyObserved();
      child.verifyObserved();
    },
    { parentSlots, verifyObject },
  );

  return {
    preparation,
    close() {
      open = false;
    },
    childView(noteRead) {
      const own: Record<string, unknown> = Object.create(null);
      const ownSlot = (key: string) => verified(() => child.own(key));
      const keys = () => verified(child.keys);
      const read = (key: string) => {
        const field = ownSlot(key);
        if (!field) return undefined;
        const value = preparation.read(field.value);
        noteRead?.(key, value);
        return value;
      };
      const view = new Proxy(own, {
        get: (_target, key) => (typeof key === 'string' ? read(key) : undefined),
        has: (_target, key) => typeof key === 'string' && !!ownSlot(key),
        ownKeys: keys,
        getOwnPropertyDescriptor(_target, key) {
          if (typeof key === 'string' && ownSlot(key))
            return { enumerable: true, configurable: true, get: () => read(key) };
          return undefined;
        },
        set: () => preparation.guard(refuse),
        deleteProperty: () => preparation.guard(refuse),
        defineProperty: () => preparation.guard(refuse),
        setPrototypeOf: () => preparation.guard(refuse),
        preventExtensions: () => preparation.guard(refuse),
      });
      preparation.view(view, keys, own, read);
      return view;
    },
  };
}
