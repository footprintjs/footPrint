import type { MapperPreparation } from './nativeMountPort.js';
import type { StageContext } from './StageContext.js';

// This private mount accepts a bounded plain-data graph for each mapper invocation.
const MAX_SLOTS = 4_096;
const MAX_DEPTH = 64;
const unavailable = 'Native mount preparation value is unavailable or unsupported';

export function detachedMapperPreparation(context: StageContext): MapperPreparation {
  const detachRead = detachedGraph(context);
  let failure: { error: unknown } | undefined;

  function read(value: unknown): unknown {
    if (failure) throw failure.error;
    try {
      if (value === undefined) throw new TypeError(unavailable);
      const copy = detachRead(value);
      // Another key may have attached a stricter rule to an object already copied in this call.
      context.copyOfSelected(copy, value);
      return copy;
    } catch (error) {
      failure = { error };
      throw error;
    }
  }

  return {
    read,
    fallback(target, key, receiver) {
      return typeof key === 'string' && !Reflect.has(target, key)
        ? read(undefined)
        : Reflect.get(target, key, receiver);
    },
    finish(value) {
      // The mapper can catch a refused read, but it cannot publish from that preparation.
      if (failure) throw failure.error;
      return detachedGraph(context)(value);
    },
  };
}

function detachedGraph(context: StageContext) {
  const seen = new WeakMap<object, object>();
  let remaining = MAX_SLOTS;

  function copy(value: unknown, depth: number): unknown {
    if (value === null || value === undefined) return value;
    const type = typeof value;
    if (type === 'function' || type === 'symbol' || depth > MAX_DEPTH) throw new TypeError(unavailable);
    if (typeof value !== 'object') return value;

    const existing = seen.get(value);
    if (existing) {
      context.sameRuleFor(existing, value);
      return existing;
    }

    const prototype = Object.getPrototypeOf(value);
    const array = Array.isArray(value);
    if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null)
      throw new TypeError(unavailable);
    const keys = Reflect.ownKeys(value);
    remaining -= 1 + Math.max(keys.length, array ? value.length : 0);
    if (remaining < 0) throw new TypeError(unavailable);

    const detached: object = array ? new Array(value.length) : Object.create(prototype);
    seen.set(value, detached);
    // Follow every copied object's remembered disclosure rule, including aliases inside clear roots.
    context.sameRuleFor(detached, value);
    for (const key of keys) {
      if (array && key === 'length') continue;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (typeof key !== 'string' || !descriptor?.enumerable || !Object.hasOwn(descriptor, 'value'))
        throw new TypeError(unavailable);
      Object.defineProperty(detached, key, {
        configurable: true,
        enumerable: true,
        writable: true,
        value: copy(descriptor.value, depth + 1),
      });
    }
    return detached;
  }

  return <T>(value: T): T => copy(value, 0) as T;
}
