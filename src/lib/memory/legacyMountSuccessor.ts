import { type MountGraph, type MountNode, type MountSuccessor, unavailableMountSettlement } from './nativeMountPort.js';

export interface LegacyMountSuccessor {
  readonly kind: 'legacy';
  verify(graph: MountGraph): void;
  open(graph: MountGraph, verifyOwner: () => void, claim: () => void): MountSuccessor;
}

/** Keep the original settled-mount dispatch contract when the checked profile was not selected. */
export function legacyMountSuccessor(mount: MountNode, next: MountNode, graph: MountGraph): LegacyMountSuccessor {
  const root = graph.root;
  const fn = stageFunction(next, graph.stageMap);
  const decider = ownMountField(next, 'deciderFn');
  if (!fn || unsupportedSuccessor(next)) unavailableMountSettlement();
  return {
    kind: 'legacy',
    verify(current) {
      if (
        current.root !== root ||
        ownMountField(mount, 'next') !== next ||
        stageFunction(next, current.stageMap) !== fn ||
        ownMountField(next, 'deciderFn') !== decider ||
        unsupportedSuccessor(next)
      )
        unavailableMountSettlement();
    },
    open(_current, verifyOwner, claim) {
      return (target, overlay) => {
        if (target !== next || overlay) unavailableMountSettlement();
        verifyOwner();
        claim();
        return fn;
      };
    },
  };
}

// Ordinary dispatch also consults inherited values. The declared legacy path accepts own dispatch data.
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
    ownMountField(node, 'selectorFn') ||
      ownMountField(node, 'isSubflowRoot') ||
      ownMountField(node, 'isLoopRef') ||
      ownMountField(node, 'isDynamicParallel') ||
      ownMountField(node, 'parallelForEach'),
  );
}

export function ownMountField<T extends object, K extends keyof T>(target: T, key: K): T[K] | undefined {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  if (descriptor && !Object.hasOwn(descriptor, 'value')) unavailableMountSettlement();
  return descriptor?.value as T[K] | undefined;
}

function stageFunction(node: MountNode, stageMap: ReadonlyMap<string, unknown>): object | undefined {
  const explicit = ownMountField(node, 'fn');
  if (typeof explicit === 'function') return explicit;
  const byId = stageMap.get(ownMountField(node, 'id') as string);
  const mapped = byId === undefined ? stageMap.get(ownMountField(node, 'name') as string) : byId;
  return typeof mapped === 'function' ? mapped : undefined;
}
