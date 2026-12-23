/**
 * RunTable and the persistent map under it: the same answers as one native `Map` copied for each table, for a fixed
 * price. The copy is the oracle, because it is what the traverser did for each child before.
 */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  type PersistentMap,
  entriesOf,
  find,
  hashOf,
  put,
} from '../../../../src/lib/engine/traversal/persistentMap.js';
import { RunTable } from '../../../../src/lib/engine/traversal/runTable.js';

const sorted = <V>(entries: Iterable<[string, V]>) => [...entries].sort(([a], [b]) => (a < b ? -1 : 1));

/** Two different ids with the same hash: found, not written down, so a change of the hash cannot make it a non-test. */
function twins(): [string, string] {
  const seen = new Map<number, string>();
  for (let i = 0; ; i++) {
    const id = `id~${i}`;
    const other = seen.get(hashOf(id));
    if (other !== undefined) return [other, id];
    seen.set(hashOf(id), id);
  }
}
const [twinA, twinB] = twins();
const IDS = ['a', 'b', 'a/b', 'each~0', 'each~0/item', '', '__proto__', 'constructor', 'toString', twinA, twinB];

describe('RunTable answers as a map copied for each table would', () => {
  type Step = { table: number; does: 'set' | 'child' | 'with' | 'read'; id: string; value: number | undefined };
  const step: fc.Arbitrary<Step> = fc.record({
    table: fc.nat(),
    does: fc.constantFrom('set' as const, 'set' as const, 'child' as const, 'with' as const, 'read' as const),
    id: fc.constantFrom(...IDS),
    value: fc.option(fc.nat(9), { nil: undefined }), // an entry can hold `undefined`
  });

  it('for every table of a tree of them, whatever order they are added to in', () => {
    fc.assert(
      fc.property(fc.uniqueArray(fc.constantFrom(...IDS)), fc.array(step, { maxLength: 60 }), (own, steps) => {
        const chart = new Map<string, number | undefined>(own.map((id, i) => [id, i]));
        const tables = [{ real: RunTable.from(chart), copy: new Map(chart) }];
        for (const { table, does, id, value } of steps) {
          const { real, copy } = tables[table % tables.length];
          if (does === 'set') {
            real.set(id, value);
            copy.set(id, value);
          } else if (does === 'child') {
            // The two ways a traverser is handed its parent's table.
            const child = value === undefined ? RunTable.from(real) : RunTable.fromRecord(real.asRecord());
            tables.push({ real: child, copy: new Map(copy) });
          } else if (does === 'with') {
            tables.push({ real: real.with([[id, value]]), copy: new Map([...copy, [id, value]]) });
          } else {
            real.toMap(); // kept until the next change, and no longer
          }
        }
        for (const { real, copy } of tables) {
          const record = real.asRecord();
          for (const id of [...IDS, 'never put in']) {
            expect(real.get(id)).toBe(copy.get(id));
            expect(real.has(id)).toBe(copy.has(id));
            expect(record[id]).toBe(copy.get(id));
            expect(Object.hasOwn(record, id)).toBe(copy.has(id));
          }
          const entries = sorted(copy);
          expect(sorted(real)).toEqual(entries);
          expect(sorted(real.entries())).toEqual(entries);
          expect(sorted(Object.entries(record))).toEqual(entries);
          expect(sorted(real.toMap())).toEqual(entries);
          expect([...real.keys()].sort()).toEqual([...copy.keys()].sort());
          expect([...real.values()].sort()).toEqual([...copy.values()].sort());
          expect(real.size).toBe(copy.size);
          const visited: [string, number | undefined][] = [];
          real.forEach((value, id) => visited.push([id, value]));
          expect(sorted(visited)).toEqual(entries);
        }
        expect([...chart]).toEqual(own.map((id, i) => [id, i])); // what it started from is never changed
      }),
      { numRuns: 500 },
    );
  });

  it('starts from a chart’s record with its own entries only, `__proto__` among them', () => {
    const record = JSON.parse('{"__proto__": 1, "a": 2}') as Record<string, number>;
    const table = RunTable.fromRecord(record);
    expect(sorted(table)).toEqual([
      ['__proto__', 1],
      ['a', 2],
    ]);
    record.a = 3;
    expect(table.get('a')).toBe(2);
    expect([...RunTable.fromRecord(undefined)]).toEqual([]);

    const map = new Map([['a', 1]]);
    const ofMap = RunTable.from(map);
    map.set('a', 2);
    expect(ofMap.get('a')).toBe(1);
  });

  it('as a record it is live, read-only, and has nothing but its entries', () => {
    const table = RunTable.fromRecord({ a: 1 });
    const record = table.asRecord();
    table.set('b', 2);
    expect(record).toEqual({ a: 1, b: 2 });
    expect(Reflect.has(record, 'constructor')).toBe(false);
    expect(Object.getPrototypeOf(record)).toBeNull();
    expect(Object.getOwnPropertyDescriptor(record, 'b')).toEqual({
      value: 2,
      enumerable: true,
      configurable: true,
      writable: false,
    });
    expect(() => {
      record.c = 3;
    }).toThrow(TypeError);
    expect(() => {
      delete record.a;
    }).toThrow(TypeError);
    expect(sorted(table)).toEqual([
      ['a', 1],
      ['b', 2],
    ]);
  });

  it('the native map a checked mount asks for is a real one, made once for each state of the table', () => {
    const table = RunTable.from(new Map([['a', 1]]));
    const map = table.toMap();
    expect(Object.getPrototypeOf(map)).toBe(Map.prototype);
    expect(Map.prototype.get.call(map, 'a')).toBe(1);
    expect(table.toMap()).toBe(map);
    table.set('a', 2);
    expect(Map.prototype.get.call(table.toMap(), 'a')).toBe(2);
    expect(map.get('a')).toBe(1);
  });
});

describe('the persistent map', () => {
  it('keeps two ids with one hash apart, and replaces either', () => {
    expect(twinA).not.toBe(twinB);
    expect(hashOf(twinA)).toBe(hashOf(twinB));
    const both = put(put(undefined, twinA, 1), twinB, 2);
    const changed = put(put(both, twinA, 3), twinA, 4);
    expect(sorted(entriesOf(both))).toEqual(sorted([[twinA, 1] as [string, number], [twinB, 2]]));
    expect(sorted(entriesOf(changed))).toEqual(sorted([[twinA, 4] as [string, number], [twinB, 2]]));
    expect(find(changed, 'id~x')).toBeUndefined();
  });

  /** The array slots copied to put one more entry into a map of `n`, the most and the average over 1,000 entries. */
  function slotsForOneMore(n: number) {
    let map: PersistentMap<number>;
    for (let i = 0; i < n; i++) map = put(map, `each~${i}/item`, i);
    const { slice } = Array.prototype;
    let slots = 0;
    let most = 0;
    Object.assign(Array.prototype, {
      slice(this: unknown[], ...range: []) {
        slots += this.length;
        return slice.apply(this, range);
      },
    });
    try {
      for (let i = 0; i < 1000; i++) {
        const before = slots;
        put(map, `each~${n + i}/item`, i); // each into the same map, as a thousand children would
        most = Math.max(most, slots - before);
      }
    } finally {
      Object.assign(Array.prototype, { slice });
    }
    return { most, average: slots / 1000 };
  }

  it('a new version copies a few short arrays, not the map: about 3 levels at 1,000 entries, 4 at 100,000', () => {
    const thousand = slotsForOneMore(1000);
    const hundredThousand = slotsForOneMore(100_000);
    expect(thousand.average).toBeLessThan(3 * 32);
    expect(hundredThousand.average).toBeLessThan(4.5 * 32);
    expect(hundredThousand.most).toBeLessThanOrEqual(7 * 32);
  });
});
