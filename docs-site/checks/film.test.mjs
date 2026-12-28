/** The words of How it works, and the runs it can tell of. */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as how from '../src/how-it-works/script.ts';
import { run } from './film-run.mjs';

const words = (beats) => beats.map(({ h, s, code = '' }) => `${h} ${s} ${code}`).join(' ');
test('the words take their values from the run', () => {
  assert.match(words(how.beats(run({ total: '777' }))), /adds them up: 777\..*because 777\./);
});

test('it accepts the run it tells of, and refuses one that takes the other way', () => {
  assert.equal(how.agrees(run()).prices.length, 2);
  assert.throws(() => how.agrees(run({ express: false })), /the fork matched its rule and took Express/);
});

for (const [label, change] of [
  ['a step is missing', (one) => ({ ...one, steps: one.steps.filter(({ stage }) => stage !== 'note') })],
  ['somebody reads the note', (one) => ({ ...one, steps: one.steps.map((step) => (step.stage === 'day' ? { ...step, reads: [...step.reads, ['note', 'Thank you!']] } : step)) })],
  ['the walk back is shorter', (one) => ({ ...one, why: one.why.slice(1) })],
  ['the walk back no longer says where it stops', (one) => ({ ...one, gaps: [] })],
])
  test(`it refuses a run where ${label}`, () => assert.throws(() => how.agrees(change(run())), /no longer shows/));

test('its end names the libraries as the rest of the site does', () => {
  assert.deepEqual(how.OTHERS.map(([name]) => name), ['agentfootprint', 'HACI Footprint', 'VizFootprint', 'Flow Lens']);
});
