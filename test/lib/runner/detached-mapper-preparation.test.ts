import { SharedMemory } from 'foottrace/write';
import { expect, it } from 'vitest';

import { detachedMapperPreparation } from '../../../src/lib/memory/detachedMapperPreparation.js';
import { StageContext } from '../../../src/lib/memory/StageContext.js';

const refusal = 'Native mount preparation value is unavailable or unsupported';
const preparation = () =>
  detachedMapperPreparation(new StageContext('', 'Selected mount', 'selected', new SharedMemory()));

it('retains aliases within private data and publishes an independent prepared graph', () => {
  const prep = preparation();
  const nested = { labels: ['initial'] };
  const parent = { first: nested, second: nested };
  const draft = prep.read(parent) as typeof parent;
  expect(draft.first).toBe(draft.second);
  expect(prep.read(nested)).toBe(draft.first);
  draft.first.labels.push('working');
  expect(nested.labels).toEqual(['initial']);
  const result = prep.finish({ returned: draft.second });
  expect(result.returned.labels).toEqual(['initial', 'working']);
  draft.second.labels.push('later');
  expect(result.returned.labels).toEqual(['initial', 'working']);
});

it('keeps a refused read effective when the caller tries to finish afterward', () => {
  const prep = preparation();
  const local = { visible: true };
  expect(prep.fallback(local, 'visible', local)).toBe(true);
  expect(prep.fallback(local, Symbol.iterator, local)).toBeUndefined();
  expect(() => prep.fallback(local, 'missing', local)).toThrow(refusal);
  expect(() => prep.read(1)).toThrow(refusal);
  expect(() => prep.finish({ accepted: true })).toThrow(refusal);
});

it.each([new Date(0), new Map(), () => 1, Symbol('unsupported'), new Array(4097)])(
  'refuses unsupported or oversized data',
  (value) => {
    expect(() => preparation().read(value)).toThrow(refusal);
  },
);

it('limits nesting and refuses accessor or symbol output data before evaluating it', () => {
  let nested: unknown = 'leaf';
  for (let depth = 0; depth < 66; depth++) nested = { nested };
  expect(() => preparation().read(nested)).toThrow(refusal);
  let invoked = false;
  const result = {
    get selected() {
      invoked = true;
      return 'value';
    },
  };
  expect(() => preparation().finish(result)).toThrow(refusal);
  expect(invoked).toBe(false);
  expect(() => preparation().finish({ [Symbol('unsupported')]: 'value' })).toThrow(refusal);
  const privateValue = Object.assign(Object.create(null) as Record<string, unknown>, { flag: true });
  const finished = preparation().finish(privateValue);
  expect(Object.getPrototypeOf(finished)).toBeNull();
  expect(finished.flag).toBe(true);
});

it('preserves cycles within a bounded data-only copy', () => {
  const original: { back?: object } = {};
  original.back = original;
  const copied = preparation().finish(original);
  expect(copied).not.toBe(original);
  expect(copied.back).toBe(copied);
});
