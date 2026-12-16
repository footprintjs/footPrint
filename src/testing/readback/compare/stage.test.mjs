import { expect, it } from 'vitest';
import { savedReadback } from '../../../testing.ts';
import { recording } from '../fixture.mjs';

it.each(['full', 'delta'])('compares actual saved values, basis and folded state (%s)', async (encoding) => {
  const result = await savedReadback(await recording(encoding));
  expect(result.status).toBe('checked');
  expect(result.rows).toHaveLength(5);
  expect(result.rows[0].saved.value).toBe(2);
  expect(result.rows[1].saved.basis).toContain('deleted');
  expect(result.rows[2].saved.basis).toContain('never-written');
});
it('saved sentence unavailability does not turn into an empty successful answer', async () => {
  const scenario = await recording();
  const result = await savedReadback({
    ...scenario,
    queries: [...scenario.queries, { name: 'narrative', kind: 'sentences' }],
  });
  expect(result.status).toBe('partial');
  expect(result.rows.at(-1)).toEqual({
    name: 'narrative',
    status: 'unavailable',
    reason: 'plain-record-has-no-narrative-recorder-snapshot',
  });
});
it('two hidden variants retain identical permitted public answers', async () => {
  const a = await savedReadback(await recording('delta', 'one'));
  const b = await savedReadback(await recording('delta', 'two'));
  expect(a.rows.map((r) => r.saved)).toEqual(b.rows.map((r) => r.saved));
});
it('a public-query mismatch is still a failure with the original assertion', async () => {
  const original = new Error('wrong public answer');
  let checks = 0;
  await expect(
    savedReadback({
      ...(await recording()),
      assertEqual() {
        checks++;
        throw original;
      },
    }),
  ).rejects.toBe(original);
  expect(checks).toBe(1);
});

it('names an unsupported saved query instead of substituting a state query', async () => {
  let checks = 0;
  const result = await savedReadback({
    ...(await recording()),
    queries: [{ name: 'unsupported', kind: 'other' }],
    assertEqual() {
      checks++;
    },
  });
  expect(result.status).toBe('partial');
  expect(result.rows).toEqual([{ name: 'unsupported', status: 'unavailable', reason: 'query-kind-unavailable' }]);
  expect(checks).toBe(0);
});
