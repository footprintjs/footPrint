/**
 * reactive/allowlist -- Determines which values should be wrapped in deep Proxies.
 *
 * Only plain objects ({}) and arrays get deep Proxy wrapping for write interception.
 * Everything else (Date, Map, Set, RegExp, class instances, TypedArrays, etc.) is
 * returned unwrapped to prevent internal slot errors.
 *
 * V8 Proxy traps cannot forward internal slots ([[DateValue]], [[MapData]], etc.),
 * so proxying a Date and calling .getTime() throws "this is not a Date object".
 * Vue 3 and MobX both use the same allowlist approach.
 */

/** Object.prototype.toString tags for built-in types that must NOT be proxied. */
const NON_PROXY_TAGS = new Set([
  'Date',
  'RegExp',
  'Map',
  'Set',
  'WeakMap',
  'WeakSet',
  'ArrayBuffer',
  'SharedArrayBuffer',
  'DataView',
  'Error',
  'EvalError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'TypeError',
  'URIError',
  'Promise',
  'Int8Array',
  'Uint8Array',
  'Uint8ClampedArray',
  'Int16Array',
  'Uint16Array',
  'Int32Array',
  'Uint32Array',
  'Float32Array',
  'Float64Array',
  'BigInt64Array',
  'BigUint64Array',
  'WeakRef',
  'FinalizationRegistry',
]);

/**
 * Is `value` a plain object: its prototype is `null` or ends the chain, as `Object.prototype` does?
 *
 * Never compared with this realm's `Object.prototype`: under Jest, or in any `vm` context, what
 * `structuredClone` hands back (so all committed state) has the outer realm's. Told it was a class
 * instance, the scope handed it out raw, and a nested write in a later stage left no row in the log.
 *
 * Decided by the PROTOTYPE, never by a `.constructor` read: `constructor` is an
 * ordinary key, so state such as `{ constructor: 'Foo' }` is data and must still
 * count as a plain object. The one plain-object rule for reactive/ (the
 * allowlist, the JSON projection and the handle walk).
 */
export function isPlainObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value);
  return proto === null || Object.getPrototypeOf(proto) === null;
}

/**
 * Returns true if the value should be wrapped in a deep Proxy.
 *
 * Only plain objects ({}) and arrays are wrappable.
 * Primitives, null, Date, Map, Set, RegExp, class instances, etc. are NOT wrapped.
 *
 * Detection strategy (order matters):
 * 1. Primitives and null -> false (fast exit)
 * 2. Frozen/sealed objects -> false (nested set traps would silently fail)
 * 3. Arrays -> true (fast exit)
 * 4. Prototype check -> plain objects ({@link isPlainObject}) are wrappable
 * 5. Tag check -> catch built-ins with internal slots (Date, Map, Set, etc.)
 * 6. Everything else -> class instance, not wrappable
 *
 * Prototype check comes BEFORE tag check to prevent Symbol.toStringTag spoofing:
 * a plain object with { [Symbol.toStringTag]: 'Date' } would fool the tag check
 * but is correctly identified as a plain object by its prototype.
 */
export function shouldWrapWithProxy(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false;

  // Frozen/sealed objects: nested set traps would silently fail, so return unwrapped.
  // Users must replace the entire value: scope.config = { ...scope.config, key: 'new' }
  if (Object.isFrozen(value) || Object.isSealed(value)) return false;

  if (Array.isArray(value)) return true;

  // Plain objects and null-prototype objects -- wrappable (no tag check needed)
  if (isPlainObject(value)) return true;

  // Built-ins with internal slots -- not wrappable
  const tag = Object.prototype.toString.call(value).slice(8, -1);
  if (NON_PROXY_TAGS.has(tag)) return false;

  // Any remaining non-Object constructor = class instance -- not wrappable
  return false;
}
