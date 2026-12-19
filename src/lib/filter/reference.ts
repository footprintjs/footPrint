declare const reference: unique symbol;

/** An opaque key supplied by ref(). Only its issuing runtime can resolve it. */
export type NumericReference<Key extends string> = { readonly [reference]: Key };

let issued: WeakMap<object, string> | undefined;

/** @internal A reference has no author-readable payload, and never enters a saved record. */
export function issueReference<Key extends string>(key: Key): NumericReference<Key> {
  const token = Object.freeze(Object.create(null)) as NumericReference<Key>;
  (issued ??= new WeakMap()).set(token, key);
  return token;
}

/** No structural test, property access or proxy inspection. */
export function referenceKey(value: unknown): string | undefined {
  return value !== null && typeof value === 'object' ? issued?.get(value) : undefined;
}
