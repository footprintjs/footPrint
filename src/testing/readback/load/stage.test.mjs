import { expect, it } from 'vitest';
import { savedReadback } from '../../../testing.ts';
import { recording } from '../fixture.mjs';

it.each([
  ['missing', () => [], 'stored-root-missing'],
  ['no close', (entries) => entries.filter((e) => e.kind !== 'closed'), 'stored-root-incomplete'],
  [
    'missing commit',
    (entries) => {
      let removed = false;
      return entries.filter((e) => {
        if (e.kind === 'commit' && !removed) {
          removed = true;
          return false;
        }
        return true;
      });
    },
    'stored-record-gaps',
  ],
  ['unread duplicate', (entries) => [...entries, entries[0]], 'stored-entries-unread'],
])('keeps %s evidence unavailable without invoking the equality callback', async (_label, transform, reason) => {
  const scenario = await recording();
  let comparisons = 0;
  const result = await savedReadback({
    ...scenario,
    entries: transform(scenario.entries),
    assertEqual() {
      comparisons++;
    },
  });
  expect(result).toMatchObject({ status: 'unavailable', reason });
  expect(comparisons).toBe(0);
  expect(result.rows).toEqual([]);
});

it.each([
  [
    'unknown live address',
    (scenario) => ({ ...scenario, live: { ...scenario.live, logAddress: undefined } }),
    'live-log-address-unavailable',
  ],
  ['another root', (scenario) => ({ ...scenario, rootId: 'another-root' }), 'saved-root-address-mismatch'],
])('does not compare %s as if it belonged to the live source', async (_name, change, reason) => {
  let reads = 0;
  const scenario = change(await recording());
  const entries = {
    *[Symbol.iterator]() {
      reads++;
      throw new Error('must not open another address');
    },
  };
  expect(await savedReadback({ ...scenario, entries })).toMatchObject({ status: 'unavailable', reason });
  expect(reads).toBe(0);
});

it.each(
  [
    [],
    [{ name: ' ', kind: 'state' }],
    [
      { name: 'a', kind: 'state' },
      { name: 'a', kind: 'state' },
    ],
  ].map((queries) => ({ queries })),
)('does not count an empty or ambiguous query set as checked', async ({ queries }) => {
  const scenario = await recording();
  await expect(savedReadback({ ...scenario, queries })).rejects.toMatchObject({ code: 'scenario-unavailable' });
});

it('checks all admitted query names even if the caller changes the declaration during comparison', async () => {
  const scenario = await recording();
  const names = scenario.queries.map((query) => query.name);
  const result = await savedReadback({
    ...scenario,
    assertEqual(a, b) {
      if (scenario.queries.length) scenario.queries[1].name = 'changed';
      scenario.queries.length = 0;
      expect(a).toEqual(b);
    },
  });
  expect(result.status).toBe('checked');
  expect(result.rows.map((row) => row.name)).toEqual(names);
});
