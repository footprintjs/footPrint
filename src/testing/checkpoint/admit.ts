export type CheckpointAdmission =
  | { status: 'admitted'; checkpoint: Record<string, unknown> }
  | { status: 'unavailable'; reason: 'checkpoint-not-plain-data'; path: string };

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
class NotPlainData {
  constructor(readonly path: string) {}
}

function record(value: unknown): value is Record<string, Json> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Copies descriptor values only: neither getters nor toJSON participate. */
function copy(value: unknown, path: string, active: Set<object>): Json {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'object' || value === null || active.has(value)) throw new NotPlainData(path);
  const array = Array.isArray(value);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== (array ? Array.prototype : Object.prototype) && !(prototype === null && !array))
    throw new NotPlainData(path);
  active.add(value);
  try {
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const out: Json[] | Record<string, Json> = array ? [] : {};
    for (const key of Reflect.ownKeys(descriptors)) {
      if (typeof key !== 'string') throw new NotPlainData(path);
      const descriptor = descriptors[key];
      if (array && key === 'length') continue;
      if (!Object.hasOwn(descriptor, 'value') || !descriptor.enumerable) throw new NotPlainData(path + '.' + key);
      if (array && (!/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= descriptors.length.value))
        throw new NotPlainData(path + '.' + key);
      Object.defineProperty(out, key, {
        value: copy(descriptor.value, path + '.' + key, active),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    if (array && (out as Json[]).length !== descriptors.length.value) throw new NotPlainData(path);
    // Matching length alone cannot establish density (e.g. [, 1]).
    if (array && Object.keys(out).length !== (out as Json[]).length) throw new NotPlainData(path);
    return out;
  } finally {
    active.delete(value);
  }
}

/**
 * The kit accepts ordinary detached JSON data, not arbitrary host objects or
 * adversarial Proxies. Native checkpoint format/version checks still belong to
 * resume(). This optional admission does not change trusted native resume.
 */
export function admitDetachedCheckpoint(value: unknown): CheckpointAdmission {
  try {
    const data = copy(value, '$', new Set());
    if (!record(data)) throw new NotPlainData('$');
    return { status: 'admitted', checkpoint: data };
  } catch (error) {
    if (!(error instanceof NotPlainData)) throw error;
    return { status: 'unavailable', reason: 'checkpoint-not-plain-data', path: error.path };
  }
}
