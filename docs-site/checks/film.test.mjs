import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as how from '../src/how-it-works/script.ts';
import * as north from '../src/north-star/script.ts';
import * as plan from '../src/north-star/plan.ts';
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
    /arrives in 5 days because.*because the total was 61\./,
  );
  const other = run({ express: false });
  other.steps[1].writes = [['tier', 'basic']];
  other.steps[4].writes = [['ship', 'by boat']];
  assert.match(words(north.beats(other)), /it went by boat, because no rule matched a basic tier/);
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

test('the code shown in each box of the home page film is in that step of the chart', () => {
  const source = readFileSync(new URL('../src/order/order.ts', import.meta.url), 'utf8');
  const calls = source.split(/(?=\.add|flowChart<)/);
  const ids = Object.keys(plan.CODE);
  assert.equal(ids.length, plan.FILLS.length);
  for (const id of ids) {
    const call =
      calls.find((one) => one.startsWith(`.addFunctionBranch('${id}'`)) ??
      calls.find((one) => one.includes(`, '${id}')`));
    assert.ok(call, `order.ts has no step ${id}`);
    const [shown] = plan.CODE[id].split('…');
    assert.ok(call.includes(shown), `${id} does not say ${shown}`);
  }
});

test('the light of the helper is on one sheet at a time, and goes on and off softly', () => {
  assert.equal(plan.reading(north.T.read), undefined);
  plan.READS.forEach((sheet, n) => {
    const middle = plan.reading(plan.readAt(n) + plan.READ_FOR / 2);
    assert.deepEqual(middle, { sheet, lit: 1 });
    assert.equal(plan.reading(plan.readAt(n) + 0.0001).lit < 0.01, true);
  });
  assert.equal(plan.reading(plan.againAt(1) + 0.4).sheet, plan.READS[1]);
});

test('the helper of the home page film is only ever sent forward in time', () => {
  plan.pathTimes.forEach((at, n) => assert.ok(n === 0 || at > plan.pathTimes[n - 1], `stop ${n} at ${at}`));
  assert.ok(plan.pathTimes.at(-1) <= north.T.end);
});

test('each part of the home page film is over before the next one needs the table', () => {
  const { T } = north;
  const last = plan.READS.length - 1;
  assert.ok(Math.max(...plan.SHEETS.map(({ at }) => at)) < T.read);
  assert.ok(plan.readAt(last) + plan.READ_FOR <= T.forget);
  assert.ok(plan.againAt(1) + plan.READ_FOR <= T.run);
  assert.ok(plan.GUESSES.at(-1).at + plan.DRAWN <= T.snap);
  for (const box of plan.FILLS) {
    assert.ok(plan.risesAt(box) + 0.55 < plan.filledAt(box), `box ${box} is filled before it stands`);
    assert.ok(plan.filledAt(box) + 0.62 < T.built);
  }
  assert.equal(new Set(plan.FILLS).size, 7);
});

test('the walk back goes from the last box to the first, and the beats follow each other', () => {
  const order = [5, 4, 3, 2, 1, 0].map((box) => plan.backAt(plan.boxAt(box)));
  order.forEach((at, n) => assert.ok(n === 0 || at > order[n - 1]));
  assert.equal(order.at(-1), north.T.found);
  const beats = north.beats(run({ express: false }));
  beats.forEach((beat, n) => assert.ok(beat.to > beat.from && (n === 0 || beat.from >= beats[n - 1].to), beat.id));
});
