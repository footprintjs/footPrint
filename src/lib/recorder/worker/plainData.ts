/**
 * structuredClone preserves shared backing stores and can copy an entire buffer
 * behind a partial view. Accept only ordinary data after capture. A seen set
 * also lets structured-cloneable cycles through without recursive calls.
 */
export function isPlainData(payload: unknown): boolean {
  const seen = new Set<object>();
  const pending = [payload];
  while (pending.length > 0) {
    const item = pending.pop();
    if (typeof item === 'function' || typeof item === 'symbol') return false;
    if (item === null || typeof item !== 'object' || seen.has(item)) continue;
    const proto = Object.getPrototypeOf(item);
    // A plain object from another realm can have a different Object.prototype.
    if (!Array.isArray(item) && proto !== null && Object.getPrototypeOf(proto) !== null) return false;
    seen.add(item);
    for (const key of Object.keys(item)) {
      const field = Object.getOwnPropertyDescriptor(item, key);
      if (!field || !Object.hasOwn(field, 'value')) return false;
      pending.push(field.value);
    }
  }
  return true;
}
