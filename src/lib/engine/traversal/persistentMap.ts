/**
 * persistentMap: a map from ids to values in which adding an entry gives a NEW map and leaves the old one as it was.
 *
 * WHY: a child run sees its parent's tables as they stood when it started, while the parent goes on adding to them.
 * With a plain map that takes one copy for each child. Here a version is one reference: two versions share everything
 * but the few nodes on the way to the entry that differs.
 *
 * It is a hash array mapped trie (Bagwell) with path copying, the structure behind Clojure's and Immutable.js's maps.
 * Five bits of an id's hash pick the slot at each level, so a thousand entries are about three steps deep, and no map
 * is deeper than seven. Reading and adding cost those steps, whatever the map holds and however many versions came
 * before. There is no removal: the traverser never takes an entry away.
 */
const BITS = 5;
const WIDTH = 1 << BITS;

/** One entry. `next` holds the entries of other ids with the same hash. */
interface Entry<V> {
  readonly id: string;
  readonly hash: number;
  readonly value: V;
  readonly next: Entry<V> | undefined;
}
type Branch<V> = readonly (Node<V> | undefined)[];
type Node<V> = Branch<V> | Entry<V>;

/** `undefined` is the empty map. */
export type PersistentMap<V> = Node<V> | undefined;

/** The entry of `id`, not its value: an id can be there with the value `undefined`. */
export function find<V>(map: PersistentMap<V>, id: string): { readonly value: V } | undefined {
  if (map === undefined) return undefined; // nothing to hash for
  const hash = hashOf(id);
  let node: PersistentMap<V> = map;
  for (let shift = 0; isBranch(node); shift += BITS) node = node[slotOf(hash, shift)];
  while (node !== undefined && node.id !== id) node = node.next;
  return node;
}

/** `map` with `id` set to `value`. `map` itself does not change. */
export function put<V>(map: PersistentMap<V>, id: string, value: V): PersistentMap<V> {
  return place(map, { id, hash: hashOf(id), value, next: undefined }, 0);
}

/** Every id and value, in the order of the hashes. */
export function* entriesOf<V>(map: PersistentMap<V>): Generator<[string, V]> {
  if (isBranch(map)) for (const node of map) yield* entriesOf(node);
  else for (let entry = map; entry !== undefined; entry = entry.next) yield [entry.id, entry.value];
}

/** FNV-1a, with its high bits folded in, because the first levels read the low ones. Exported for the collision test. */
export function hashOf(id: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193);
  return hash ^ (hash >>> 15);
}

function place<V>(node: PersistentMap<V>, entry: Entry<V>, shift: number): Node<V> {
  if (node === undefined) return entry;
  let branch: (Node<V> | undefined)[];
  if (isBranch(node)) {
    branch = node.slice();
  } else {
    if (node.hash === entry.hash) return { ...entry, next: without(node, entry.id) };
    // Two different hashes part at this level or at one below it.
    branch = new Array<Node<V> | undefined>(WIDTH);
    branch[slotOf(node.hash, shift)] = node;
  }
  const slot = slotOf(entry.hash, shift);
  branch[slot] = place(branch[slot], entry, shift + BITS);
  return branch;
}

function without<V>(entry: Entry<V> | undefined, id: string): Entry<V> | undefined {
  if (entry === undefined || entry.id === id) return entry?.next;
  return { ...entry, next: without(entry.next, id) };
}

function slotOf(hash: number, shift: number): number {
  return (hash >>> shift) & (WIDTH - 1);
}

function isBranch<V>(node: PersistentMap<V>): node is Branch<V> {
  return Array.isArray(node);
}
