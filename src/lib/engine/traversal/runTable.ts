/**
 * runTable: one of the two tables a traverser finds things in by id, its stage functions and its sub-flow definitions.
 *
 * WHY a table of its own for each traverser: concurrent runs share the built chart, and a run adds entries while it
 * runs (a lazy chart, a sub-flowchart a stage returned, one chart for each item of a batch). They belong to the
 * traverser that added them. The chart, the parent and a sibling never see them, so two siblings can hold different
 * definitions under one id. A child sees what its parent held when the child started, and nothing the parent adds later.
 *
 * WHY not a copy for each child, which keeps the same rules: every item of a batch copied an entry for every other
 * item, so the work grew with the square of the items.
 *
 * A table has two parts, always two, so a lookup never walks a chain of parents. `base` is the chart's own table,
 * copied once for the run and never changed. `added` is what the run put in or replaced: a persistent map, of which a
 * child keeps the version it started with. Both are handed on by reference.
 *
 * Ids are data. A lookup answers for an id that was put in and for nothing else: `__proto__` and `constructor` are ids
 * like any other. The order of the entries is not kept.
 */
import { type PersistentMap, entriesOf, find, put } from './persistentMap.js';

export class RunTable<V> implements ReadonlyMap<string, V> {
  private native: Map<string, V> | undefined;
  private record: Record<string, V> | undefined;

  private constructor(private readonly base: ReadonlyMap<string, V>, private added: PersistentMap<V>) {}

  /** A table of its own that starts as `source` stands now. Another run table is taken by reference, a map is copied. */
  static from<V>(source: ReadonlyMap<string, V>): RunTable<V> {
    return source instanceof RunTable
      ? new RunTable<V>(source.base, source.added)
      : new RunTable<V>(new Map(source), undefined);
  }

  /** As {@link from}, for a table spelled as a record: a chart's `subflows`, or what {@link asRecord} gave. */
  static fromRecord<V>(source: Readonly<Record<string, V>> | undefined): RunTable<V> {
    if (!source) return new RunTable<V>(new Map(), undefined);
    const table = (source as { [behind]?: RunTable<V> })[behind];
    return table ? RunTable.from(table) : new RunTable<V>(new Map(Object.entries(source)), undefined);
  }

  get(id: string): V | undefined {
    const entry = find(this.added, id);
    return entry ? entry.value : this.base.get(id);
  }

  has(id: string): boolean {
    return find(this.added, id) !== undefined || this.base.has(id);
  }

  set(id: string, value: V): void {
    this.added = put(this.added, id, value);
    this.native = undefined;
  }

  /** A new table: this one as it stands now, with `entries` put in over it. */
  with(entries: Iterable<readonly [string, V]>): RunTable<V> {
    const table = RunTable.from(this);
    for (const [id, value] of entries) table.set(id, value);
    return table;
  }

  /**
   * The same entries in a native `Map`, for the one reader that takes nothing else: a checked mount reads a stage map
   * through `Map.prototype.get` itself (`memory/mountNodeDeclaration.ts`). It costs the size of the table, so it is made
   * only when asked for, and kept until the table changes.
   */
  toMap(): Map<string, V> {
    return (this.native ??= new Map(this));
  }

  /** This table, live, as the read-only record the handlers and `TraverserOptions` know. */
  asRecord(): Record<string, V> {
    return (this.record ??= new Proxy(this, recordView) as unknown as Record<string, V>);
  }

  // The rest of a ReadonlyMap, which is what `TraverserOptions.stageMap` takes: a child is handed its parent's table
  // through it.

  *[Symbol.iterator](): Generator<[string, V]> {
    for (const entry of this.base) if (!find(this.added, entry[0])) yield entry;
    yield* entriesOf(this.added);
  }

  entries(): Generator<[string, V]> {
    return this[Symbol.iterator]();
  }

  *keys(): Generator<string> {
    for (const [id] of this) yield id;
  }

  *values(): Generator<V> {
    for (const [, value] of this) yield value;
  }

  forEach(visit: (value: V, id: string, table: ReadonlyMap<string, V>) => void): void {
    for (const [id, value] of this) visit(value, id, this);
  }

  get size(): number {
    return [...this].length;
  }
}

/** Asks a record that `asRecord` made for the table behind it. */
const behind = Symbol('footprintjs.runTable');

/** Own data entries and no prototype: exactly what the table holds. Entries are put in through the table only. */
const recordView: ProxyHandler<RunTable<any>> = {
  get: (table, id) => (typeof id === 'string' ? table.get(id) : id === behind ? table : undefined),
  has: (table, id) => typeof id === 'string' && table.has(id),
  ownKeys: (table) => [...table.keys()],
  getOwnPropertyDescriptor: (table, id) =>
    typeof id === 'string' && table.has(id)
      ? { value: table.get(id), enumerable: true, configurable: true, writable: false }
      : undefined,
  getPrototypeOf: () => null,
  defineProperty: () => false,
  deleteProperty: () => false,
};
