import type { MapperOutputView, MapperPreparation } from './nativeMountPort.js';
import type { MapperTaint, PrepareMapperTaint } from './redaction.js';
import type { StageContext } from './StageContext.js';

// This private mount accepts a bounded plain-data graph for each mapper invocation.
const MAX_SLOTS = 4_096;
const MAX_DEPTH = 64;
const unavailable = 'Native mount preparation value is unavailable or unsupported';

export function detachedMapperPreparation(context: StageContext): MapperPreparation {
  const detachRead = detachedGraph(context, new WeakMap());
  const outputViews = new WeakMap<object, MapperOutputView>();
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
    view(scope, keys, own, read) {
      outputViews.set(scope, { keys, own, read });
    },
    finish(value, taint?: MapperTaint) {
      // The mapper can catch a refused read, but it cannot publish from that preparation.
      if (failure) throw failure.error;
      return taint
        ? taint.inherit(value, prepareTaintedOutput(context, outputViews))
        : detachedGraph(context, new WeakMap(), outputViews)(value);
    },
  };
}

function prepareTaintedOutput(
  context: StageContext,
  outputViews: WeakMap<object, MapperOutputView>,
): PrepareMapperTaint {
  return (output, { sources, byName, views, records, secretReads }, combine) => {
    const copies = new WeakMap<object, object>();
    const copy = detachedGraph(context, copies, outputViews, (value) => views.get(value)?.raw ?? records.get(value));
    const admitted = copy(output);
    if (!admitted || typeof admitted !== 'object') return admitted;
    for (const [index, value] of secretReads.entries()) secretReads[index] = copy(value);

    // Inheritance only sees admitted data, including the selected inputs it searches for planted
    // values. Point the owner's existing identity tables at the admitted copies.
    for (const [value, verdict] of sources) {
      const admitted = copies.get(value);
      if (admitted) sources.set(admitted, combine(sources.get(admitted), verdict));
    }
    for (const [name, values] of byName) {
      byName.set(
        name,
        values.map((value) => (value && typeof value === 'object' ? copies.get(value) ?? value : value)),
      );
    }
    for (const [view, { verdict }] of views) {
      const admitted = copies.get(view);
      if (admitted) {
        const remembered = combine(views.get(admitted)?.verdict, combine(sources.get(admitted), verdict));
        views.set(admitted, { raw: admitted, verdict: remembered });
      }
    }
    for (const view of records.keys()) {
      const admitted = copies.get(view);
      if (admitted) records.set(admitted, admitted as Record<string, unknown>);
    }
    return admitted;
  };
}

function detachedGraph(
  context: StageContext,
  seen: WeakMap<object, object>,
  views?: WeakMap<object, MapperOutputView>,
  behind?: (value: object) => object | undefined,
) {
  let remaining = MAX_SLOTS;

  function copy(value: unknown, depth: number): unknown {
    if (value === null || value === undefined) return value;
    const type = typeof value;
    if (type === 'function' || type === 'symbol' || depth > MAX_DEPTH) throw new TypeError(unavailable);
    if (typeof value !== 'object') return value;

    const source = behind?.(value) ?? value;
    const existing = seen.get(value) ?? seen.get(source);
    if (existing) {
      seen.set(value, existing);
      context.sameRuleFor(existing, value);
      return existing;
    }

    // Only the exact view enrolled by the mapper scope can supply live reads. Taint views resolve
    // to their engine-owned backing records. Other containers are inspected by descriptor.
    const view = views?.get(source);
    const prototype = view ? Object.prototype : Object.getPrototypeOf(source);
    const array = Array.isArray(source);
    if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null)
      throw new TypeError(unavailable);
    const length = array ? (Object.getOwnPropertyDescriptor(source, 'length')?.value as number) : 0;
    if (length >= remaining) throw new TypeError(unavailable);
    const keys = view ? view.keys() : Reflect.ownKeys(source);
    remaining -= 1 + Math.max(keys.length, length);
    if (remaining < 0) throw new TypeError(unavailable);

    const detached: object = array ? new Array(length) : Object.create(prototype);
    seen.set(value, detached);
    seen.set(source, detached);
    // Follow every copied object's remembered disclosure rule, including aliases inside clear roots.
    context.sameRuleFor(detached, source);
    if (source !== value) context.sameRuleFor(detached, value);
    for (const key of keys) {
      if (array && key === 'length') continue;
      if (typeof key !== 'string') throw new TypeError(unavailable);
      const descriptor = view
        ? Object.getOwnPropertyDescriptor(view.own, key) ?? { enumerable: true, value: view.read(key) }
        : Object.getOwnPropertyDescriptor(source, key);
      if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) throw new TypeError(unavailable);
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
