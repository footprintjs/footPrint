import type { MapperOutputView, MapperPreparation, MapperSlotLookup } from './nativeMountPort.js';
import type { MapperTaint, PrepareMapperTaint } from './redaction.js';
import type { StageContext } from './StageContext.js';

// This private mount accepts a bounded plain-data graph for each mapper invocation.
const MAX_SLOTS = 4_096;
const MAX_DEPTH = 64;
const unavailable = 'Native mount preparation value is unavailable or unsupported';

export function detachedMapperPreparation(
  context: StageContext,
  verifyOutput?: () => void,
  scope?: {
    readonly parentSlots: MapperSlotLookup;
    readonly verifyObject: (value: object) => void;
  },
) {
  const detachRead = detachedGraph(context, new WeakMap(), undefined, undefined, scope?.verifyObject);
  const outputViews = new WeakMap<object, MapperOutputView>();
  const taintViews = new WeakMap<object, PropertyDescriptorMap>();
  let failure: { error: unknown } | undefined;

  function guard<T>(operation: () => T): T {
    if (failure) throw failure.error;
    try {
      return operation();
    } catch (error) {
      failure = { error };
      throw error;
    }
  }

  const preparation: MapperPreparation & { guard: typeof guard } = {
    guard,
    parentSlots: scope?.parentSlots,
    read(value) {
      return guard(() => {
        if (value === undefined && !scope) throw new TypeError(unavailable);
        const copy = detachRead(value);
        // Another key may have attached a stricter rule to an object already copied in this call.
        context.copyOfSelected(copy, value);
        return copy;
      });
    },
    fallback(target, key, receiver) {
      return typeof key === 'string' && !Reflect.has(target, key)
        ? preparation.read(undefined)
        : Reflect.get(target, key, receiver);
    },
    view(scope, keys, own, read) {
      outputViews.set(scope, { keys, own, read });
    },
    observe(taint) {
      if (taint) taint.observeView = (view) => taintViews.set(view, Object.getOwnPropertyDescriptors(view));
    },
    finish(value, taint?: MapperTaint) {
      // The mapper can catch a refused read, but it cannot publish from that preparation.
      if (failure) throw failure.error;
      verifyOutput?.();
      const output = taint
        ? taint.inherit(value, prepareTaintedOutput(context, outputViews, taintViews))
        : detachedGraph(context, new WeakMap(), outputViews, undefined, scope?.verifyObject)(value);
      verifyOutput?.();
      return output;
    },
  };
  return preparation;
}

function prepareTaintedOutput(
  context: StageContext,
  outputViews: WeakMap<object, MapperOutputView>,
  taintViews: WeakMap<object, PropertyDescriptorMap>,
): PrepareMapperTaint {
  return (output, { sources, byName, views, records, secretReads }, combine) => {
    const copies = new WeakMap<object, object>();
    const copy = detachedGraph(context, copies, outputViews, {
      views: taintViews,
      backing: (value) => views.get(value)?.raw ?? records.get(value),
    });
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

interface TaintViewSource {
  views: WeakMap<object, PropertyDescriptorMap>;
  backing(view: object): object | undefined;
}

/**
 * Keep authored data properties and deletions on a returned view. An untouched view can
 * still share the backing record's copy. Read the backing descriptor for native accessors
 * so that neither those accessors nor mapper-supplied replacements run during admission.
 */
function editedView(
  view: object,
  backing: object,
  enrolled: PropertyDescriptorMap,
  keys: (string | symbol)[],
): Map<string, PropertyDescriptor> | undefined {
  if (Object.getPrototypeOf(view) !== Object.prototype) throw new TypeError(unavailable);
  let edited = keys.length !== Object.keys(enrolled).length;
  const fields = new Map<string, PropertyDescriptor>();
  for (const key of keys) {
    if (typeof key !== 'string') throw new TypeError(unavailable);
    const current = Object.getOwnPropertyDescriptor(view, key);
    if (!current?.enumerable) throw new TypeError(unavailable);
    if (Object.hasOwn(current, 'value')) {
      fields.set(key, current);
      edited = true;
      continue;
    }
    const original = Object.hasOwn(enrolled, key) ? enrolled[key] : undefined;
    if (!original || current.get !== original.get || current.set !== original.set) throw new TypeError(unavailable);
    const descriptor = Object.getOwnPropertyDescriptor(backing, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new TypeError(unavailable);
    fields.set(key, descriptor);
  }
  return edited ? fields : undefined;
}

function detachedGraph(
  context: StageContext,
  seen: WeakMap<object, object>,
  views?: WeakMap<object, MapperOutputView>,
  taint?: TaintViewSource,
  verifyObject?: (value: object) => void,
) {
  let remaining = MAX_SLOTS;
  let remainingViewSlots = MAX_SLOTS;

  function admitView(value: object, backing: object, enrolled: PropertyDescriptorMap) {
    const keys = Reflect.ownKeys(value);
    // Distinct native views can share one backing record. Charge each descriptor once even when
    // the value copier can reuse that record's copy.
    remainingViewSlots -= 1 + keys.length;
    if (remainingViewSlots < 0) throw new TypeError(unavailable);
    return editedView(value, backing, enrolled, keys);
  }

  function copy(value: unknown, depth: number): unknown {
    if (value === null || value === undefined) return value;
    const type = typeof value;
    if (type === 'function' || type === 'symbol' || depth > MAX_DEPTH) throw new TypeError(unavailable);
    if (typeof value !== 'object') return value;

    const copied = seen.get(value);
    if (copied) {
      context.sameRuleFor(copied, value);
      return copied;
    }
    const backing = taint?.backing(value) ?? value;
    const enrolled = taint?.views.get(value);
    const edits = enrolled ? admitView(value, backing, enrolled) : undefined;
    const source = edits ? value : backing;
    const existing = seen.get(source);
    if (existing) {
      seen.set(value, existing);
      context.sameRuleFor(existing, value);
      return existing;
    }

    // Only the exact view enrolled by the mapper scope can supply live reads. Unedited taint views
    // share the copy of their backing record. Other containers are inspected by descriptor.
    const view = views?.get(source);
    if (!view) verifyObject?.(source);
    const prototype = view ? Object.prototype : Object.getPrototypeOf(source);
    const array = Array.isArray(source);
    if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null)
      throw new TypeError(unavailable);
    const length = array ? (Object.getOwnPropertyDescriptor(source, 'length')?.value as number) : 0;
    if (length >= remaining) throw new TypeError(unavailable);
    const keys = edits ? [...edits.keys()] : view ? view.keys() : Reflect.ownKeys(source);
    remaining -= 1 + Math.max(keys.length, length);
    if (remaining < 0) throw new TypeError(unavailable);

    const detached: object = array ? new Array(length) : Object.create(prototype);
    seen.set(value, detached);
    seen.set(source, detached);
    // Follow every copied object's remembered disclosure rule, including aliases inside clear roots.
    context.sameRuleFor(detached, backing);
    if (backing !== value) context.sameRuleFor(detached, value);
    for (const key of keys) {
      if (array && key === 'length') continue;
      if (typeof key !== 'string') throw new TypeError(unavailable);
      const descriptor = edits
        ? edits.get(key)
        : view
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
