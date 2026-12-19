import { deniedFilterKey, orderedOperator } from '../../filter/evaluator.js';
import { issueReference, referenceKey } from '../../filter/reference.js';

/** Flat names only. The native read-source writer accepts at most 1,024 code units per key. */
function keyOf(name: unknown): string {
  if (
    typeof name !== 'string' ||
    name.length > 1024 ||
    !name.trim() ||
    /[.\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(name) ||
    name.startsWith('$') ||
    name === 'then' ||
    name === 'asymmetricMatch' ||
    deniedFilterKey(name)
  )
    throw new TypeError('derive() requires a flat state key');
  return name;
}

/**
 * Name the numeric threshold key in a derive() rule. A reference is local to this module instance.
 * Recreate it with ref() after loading a configuration. Its data cannot be copied or serialized.
 *
 * @category Decision Branching
 */
export function ref<Key extends string>(key: Key) {
  keyOf(key);
  return issueReference(key);
}

/** Only one own, enumerable data property. A malformed rule cannot run an accessor. */
function single(value: unknown): [string, unknown] {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      const keys = Reflect.ownKeys(value);
      const name = keys[0];
      if (keys.length === 1 && typeof name === 'string') {
        const field = Object.getOwnPropertyDescriptor(value, name);
        if (field?.enumerable && Object.hasOwn(field, 'value')) return [name, field.value];
      }
    }
  }
  throw new TypeError('derive() requires one field and one comparison');
}

export function parseRule(destination: string, rule: unknown) {
  const output = keyOf(destination);
  const [leftName, condition] = single(rule);
  const left = keyOf(leftName);
  const [op, threshold] = single(condition);
  if (!orderedOperator(op)) throw new TypeError('derive() requires gt, gte, lt or lte');
  const right = typeof threshold === 'number' && Number.isFinite(threshold) ? threshold : referenceKey(threshold);
  if (right === undefined) throw new TypeError('derive() requires a finite threshold or ref()');
  if (output === left || output === right) throw new TypeError('derive() cannot overwrite an input');
  return { output, left, op, right };
}
