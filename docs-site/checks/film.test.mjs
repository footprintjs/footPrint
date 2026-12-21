import test from 'node:test';
import assert from 'node:assert/strict';
import * as how from '../src/how-it-works/script.ts';
import * as north from '../src/north-star/script.ts';
import { because, view } from '../src/how-it-works/view.ts';

// The shape `record()` gives, by hand. The site build makes the real ones and puts both through `agrees`.
const step = (id, name, writes = [], reads = [], state = writes) => ({
  id,
  stage: id.split('#')[0],
  name,
  reads,
  writes,
  says: [`Ran ${name}.`],
  state,
});
const run = ({ express = true, total = '149' } = {}) => {
  const [tier, ship, arrives] = express ? ['premium', 'express', 'tomorrow'] : ['standard', 'standard', 'in 5 days'];
  const [took, branch] = express ? ['Express', 'express#4'] : ['Standard', 'standard#4'];
  return {
    prices: [99, 50],
    steps: [
      step('add#0', 'Add up', [['total', total]]),
      step(
        'tier#1',
        'Set tier',
        [['tier', tier]],
        [['total', total]],
        [
          ['total', total],
          ['tier', tier],
        ],
      ),
      step('note#2', 'Write note', [['note', 'Thank you!']]),
      step('pick#3', 'Pick shipping', [], [['tier', tier]]),
      step(branch, took, [['ship', ship]]),
      step('day#5', 'Promise a day', [['arrives', arrives]], [['ship', ship]]),
    ],
    fork: { id: 'pick#3', took, rule: 'Premium order', key: 'tier', value: tier, matched: express },
    why: [
      { from: 'day#5', to: branch, kind: 'data', key: 'ship' },
      { from: branch, to: 'pick#3', kind: 'control', key: express ? 'Premium order' : '' },
      { from: 'pick#3', to: 'tier#1', kind: 'data', key: 'tier' },
      { from: 'tier#1', to: 'add#0', kind: 'data', key: 'total' },
    ],
    gaps: [{ id: 'add#0', used: 'args' }],
  };
};
const words = (beats) => beats.map(({ h, s, code = '' }) => `${h} ${s} ${code}`).join(' ');

test('the words of both films take their values from the run', () => {
  assert.match(words(how.beats(run({ total: '777' }))), /adds them up: 777\..*because 777\./);
  assert.match(
    words(north.beats(run({ express: false, total: '61' }))),
    /arrives in 5 days because.*came from the total: 61\./,
  );
});

test('each film accepts the run it tells of, and refuses the other one', () => {
  assert.equal(how.agrees(run()).prices.length, 2);
  assert.equal(north.agrees(run({ express: false })).prices.length, 2);
  assert.throws(() => how.agrees(run({ express: false })), /the fork matched its rule and took Express/);
  assert.throws(() => north.agrees(run()), /no longer agrees/);
});

for (const [label, change] of [
  ['a step is missing', (one) => ({ ...one, steps: one.steps.filter(({ stage }) => stage !== 'note') })],
  ['the walk back is shorter', (one) => ({ ...one, why: one.why.slice(1) })],
  ['the walk back no longer says where it stops', (one) => ({ ...one, gaps: [] })],
]) {
  test(`How it works refuses a run where ${label}`, () =>
    assert.throws(() => how.agrees(change(run())), /no longer shows/));
}

test('the way to a step holds only what led to it', () => {
  assert.deepEqual(
    because(run(), 'pick#3').map(({ to }) => to),
    ['tier#1', 'add#0'],
  );
  assert.deepEqual(because(run(), 'note#2'), []);
});

test('the live part names the rule, or the default, and where the record ends', () => {
  assert.match(view(run(), 'day#5'), /matched the rule “Premium order”/);
  assert.match(
    view(run({ express: false }), 'day#5'),
    /no rule matched at <b>Pick shipping<\/b>, so it took the default/,
  );
  assert.match(view(run(), 'day#5'), /It stops at <b>Add up<\/b>/);
  assert.match(view(run(), 'note#2'), /It read nothing/);
  assert.doesNotMatch(view(run(), 'note#2'), /It stops at/);
});

test('the live part writes recorded text as text, never as markup', () => {
  const html = view(run({ total: '<img src=x>"&' }), 'add#0');
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x&gt;&quot;&amp;/);
});
