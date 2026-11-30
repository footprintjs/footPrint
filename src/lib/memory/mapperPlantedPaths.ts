/**
 * Where `root` (an object the mapper passed on by reference) holds one of the
 * selected PRIMITIVES it read — matched by value, only against what this
 * mapper read and only inside what it passed on, so over-matching an equal
 * value is the safe side. One relative path per place, a shared object at
 * each of its paths; a cycle edge is not followed.
 */
export function plantedPaths(root: object, selectedReads: readonly unknown[]): string[] {
  const secrets = new Set<unknown>();
  const collect = (value: unknown, seen: Set<object>): void => {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') secrets.add(value);
    else if (value !== null && typeof value === 'object' && !seen.has(value)) {
      seen.add(value);
      for (const child of Object.values(value)) collect(child, seen);
    }
  };
  for (const value of selectedReads) collect(value, new Set());
  if (secrets.size === 0) return [];
  const memo = new Map<object, string[]>();
  const onPath = new Set<object>();
  const inside = (node: object): string[] => {
    const known = memo.get(node);
    if (known !== undefined) return known;
    if (onPath.has(node)) return [];
    onPath.add(node);
    const found: string[] = [];
    for (const [key, child] of Object.entries(node)) {
      if (child !== null && typeof child === 'object') for (const sub of inside(child)) found.push(`${key}.${sub}`);
      else if (secrets.has(child)) found.push(key);
    }
    onPath.delete(node);
    memo.set(node, found);
    return found;
  };
  return inside(root);
}
