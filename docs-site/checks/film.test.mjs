import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as how from '../src/how-it-works/script.ts';
import * as flow from '../src/flow-first/script.ts';
import * as plan from '../src/flow-first/plan.ts';
import * as cast from '../src/flow-first/cast.ts';
import { world } from '../src/flow-first/worlds.ts';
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
/** The two runs of the home page film: the same order, before and after the fix. */
const runs = ({ total = '100', before = {}, after = {} } = {}) => ({
  before: run({ express: false, total, ...before }),
  after: run({ total, ...after }),
});

test('the words of both films take their values from the run', () => {
  assert.match(words(how.beats(run({ total: '777' }))), /adds them up: 777\..*because 777\./);
  const told = words(flow.beats(runs({ total: '61' })));
  assert.match(told, /in 5 days, because standard, because no rule matched, because the total was 61\./);
  assert.match(told, /The next order of 61 arrives tomorrow\./);
  const other = runs();
  other.before.steps[4].writes = [['ship', 'by boat']];
  other.before.steps[5].writes = [['arrives', 'in 9 days']];
  assert.match(words(flow.beats(other)), /in 9 days, because by boat,/);
});

test('each film accepts the run it tells of, and refuses the other one', () => {
  assert.equal(how.agrees(run()).prices.length, 2);
  assert.equal(flow.agrees(runs()).before.prices.length, 2);
  assert.throws(() => how.agrees(run({ express: false })), /the fork matched its rule and took Express/);
  const { before, after } = runs();
  const sameDay = after.steps.map((one) => (one.stage === 'day' ? { ...one, writes: before.steps[5].writes } : one));
  for (const wrong of [
    runs({ total: '101' }), // not the order that is exactly 100
    runs({ before: { express: true } }), // the first run is not slow
    { before: { ...before, why: before.why.slice(1) }, after }, // the path back is shorter
    { before: { ...before, fork: { ...before.fork, matched: true } }, after }, // a rule matched in the slow run
    runs({ after: { express: false } }), // the fix changes nothing
    { before, after: { ...after, steps: sameDay } }, // it takes Express and is not faster
  ])
    assert.throws(() => flow.agrees(wrong), /no longer agrees/);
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

test('the fix in the home page film is one sign in one step, and nothing else', () => {
  const [before, after] = ['../src/order/order.ts', '../src/flow-first/fixed.ts'].map((path) => {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8');
    return source.slice(source.indexOf('import { decide'));
  });
  assert.equal(before.split(plan.CHANGE.before).length, 2);
  assert.equal(after, before.replace(plan.CHANGE.before, plan.CHANGE.after).replace('const order =', 'const fixed ='));
});

test('the helper looks at one thing at a time, and all it looked at lands on the pile', () => {
  assert.equal(plan.reading(flow.T.read), undefined);
  plan.LOOKS.forEach((look, n) => {
    assert.ok(n === 0 || look.at >= plan.LOOKS[n - 1].at + plan.LOOKS[n - 1].long - 1e-9, `look ${n}`);
    assert.equal(plan.reading(look.at + look.long / 2).lit, 1);
    assert.ok(plan.reading(look.at + 0.0001).lit < 0.01);
    assert.ok(plan.landsAt(look) > look.at && plan.landsAt(look) < flow.T.turn);
  });
});

const ANSWER = plan.FILES.findIndex((lines) => lines.some((line) => line.includes('total > 100')));
test('the piles hold what the film says they hold', () => {
  const part = (from, to) => plan.LOOKS.filter(({ at }) => at >= from && at < to).map(({ kind, n }) => `${kind} ${n}`);
  const { read, forget, dig, turn } = flow.T;
  const [session, next, live] = [part(read, forget), part(forget, dig), part(dig, turn)];
  assert.equal(session.length + next.length + live.length, plan.LOOKS.length);
  assert.ok(session.length > 0 && session.every((one) => one.startsWith('file')));
  assert.deepEqual(next, session.slice(0, next.length)); // the files again
  assert.ok(live.some((one) => one.startsWith('log')) && live.some((one) => one.startsWith('file')));
  // the sheet that holds the answer is read while building, but not found again when somebody asks why
  assert.ok(session.includes(`file ${ANSWER}`) && !live.includes(`file ${ANSWER}`));
  // the flow once for each session, the path, and the step that was opened
  assert.deepEqual(plan.FIRST_READ, ['the flow', 'the flow', 'the path', 'Set tier']);
  assert.equal(plan.FIRST_READ.filter((one) => one === 'the flow').length, plan.SCANS.length);
});

const MOST = 70; // steps of the table in a second: it hurries, but the eye can follow
test('the helper of the home page film is only ever sent forward in time, and never jumps', () => {
  plan.PATH.slice(1).forEach(([at, x, y, z], n) => {
    const [before, ...from] = plan.PATH[n];
    const far = Math.hypot(x - from[0], y - from[1], z - from[2]);
    assert.ok(at > before && far / (at - before) < MOST, `from ${before} to ${at}: ${far.toFixed(1)}`);
  });
  assert.ok(plan.PATH.at(-1)[0] <= flow.T.end);
});

test('each part of the home page film is over before the next one begins', () => {
  const { T } = flow;
  assert.ok(T.done < T.read && T.asks < T.dig && T.snap < T.turn);
  for (const box of plan.FILLS) {
    assert.ok(plan.risesAt(box) + 0.55 < T.first, `box ${box} does not stand yet when the pattern gets its name`);
    assert.ok(T.fill < plan.filledAt(box) && plan.filledAt(box) + 0.62 < T.built);
  }
  assert.equal(new Set(plan.FILLS).size, 7);
  // a new session begins between the fourth box and the fifth, and the flow is read again before it goes on
  assert.ok(plan.filledAt(plan.FILLS[3]) + 0.62 < plan.SCANS[1] && plan.SCANS[1] < plan.filledAt(plan.FILLS[4]));
  const last = (which) => plan.reaches(which, 5);
  assert.ok(last('before') < T.ask && T.ask < T.call);
  assert.ok(T.found < T.words && T.fix < T.shut && T.shut < T.rerun && last('after') < T.piles);
});

test('a run stands on its boxes in order, and the first one is walked back from the last box', () => {
  const rises = (list) => list.forEach((at, n) => assert.ok(n === 0 || at > list[n - 1]));
  rises([0, 1, 2, 3, 4, 5].map((box) => plan.reaches('before', box)));
  rises([0, 1, 2, 3, 6, 5].map((box) => plan.reaches('after', box)));
  const back = [5, 4, 3, 2, 1, 0].map((box) => plan.backAt(plan.boxAt(box)));
  rises(back);
  assert.equal(back.at(-1), flow.T.found);
  const { before, after } = plan.TRAILS;
  assert.ok(before.every(({ z }) => z === 0) && after.some(({ z }) => z === plan.BESIDE.z));
});

test('the beats of the home page film follow each other, and each has a still picture', () => {
  const beats = flow.beats(runs());
  beats.forEach((beat, n) => {
    assert.ok(beat.to > beat.from && (n === 0 || beat.from >= beats[n - 1].to), beat.name);
    assert.ok(beat.still >= beat.from && beat.still <= beat.to, beat.name);
  });
  assert.equal(new Set(beats.map(({ name }) => name)).size, beats.length);
});

test('the old way comes first, and its own sheets become the boxes of the flow', () => {
  const ids = flow.beats(runs()).map(({ id }) => id);
  assert.ok(ids.lastIndexOf('old') < ids.indexOf('turn') && ids.indexOf('turn') < ids.indexOf('first'));
  const { T } = flow;
  plan.FILES.forEach((_, sheet) => {
    assert.ok(plan.writtenAt(sheet) + plan.FLIES < T.read, `sheet ${sheet} is read before it is written`);
    const box = plan.boxOf(sheet);
    assert.ok(plan.tidyAt(sheet) >= T.turn);
    assert.ok(plan.tidyAt(sheet) + plan.TIDIES < plan.risesAt(box) + 0.13, `sheet ${sheet} goes before it has arrived`);
  });
  assert.deepEqual([...new Set(plan.FILES.map((_, sheet) => plan.boxOf(sheet)))].sort(), [...plan.FILLS].sort());
});

test('the two people never jump, and speak only while they are in the picture', () => {
  for (const [who, cues] of Object.entries(cast.CUES)) {
    cues.forEach(([when], n) => {
      if (n) assert.ok(when - cues[n - 1][0] > cast.MOVES - 1e-9, `${who} is still busy at ${when}`);
    });
    for (let t = 0; t < flow.T.end; t += 0.05) {
      const [a, b] = [cast.stands(who, t), cast.stands(who, t + 0.05)];
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 2.5 && Math.abs(a.mood - b.mood) < 0.6, `${who} at ${t.toFixed(2)}`);
    }
    let over = -Infinity;
    for (const [from, until] of Object.values(cast.SAYS[who])) {
      assert.ok(from >= over && until - from > 1.79, `${who} speaks too soon, or too short, at ${from}`);
      assert.ok(
        cast.THERE[who].some(([comes, goes]) => comes <= from && goes >= until - 0.2),
        `${who} is not there at ${from}`,
      );
      over = until;
    }
  }
});

test('each part of the home page film has its own place, and its words can be read there', () => {
  const beats = flow.beats(runs());
  const sky = (name) => world(beats.find((beat) => beat.name === name).still).sky.join();
  const skies = ['Vibe coding', 'It reads', 'Flow first', 'Live', 'Own the flow'].map(sky);
  assert.equal(new Set(skies).size, skies.length);
  const light = (rgb) =>
    rgb
      .map((part) => part / 255)
      .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4))
      .reduce((sum, part, i) => sum + part * [0.2126, 0.7152, 0.0722][i], 0);
  const css = readFileSync(new URL('../src/flow-first/flow-first.css', import.meta.url), 'utf8');
  for (const name of ['--ink', '--soft', '--good', '--warn']) {
    const [, hex] = css.match(new RegExp(`${name}: #([0-9a-f]{6})`));
    const ink = light([0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16)));
    for (let t = 0; t <= flow.T.end; t += 0.1)
      assert.ok((ink + 0.05) / (light(world(t).sky) + 0.05) >= 4.5, `${name} at ${t.toFixed(1)}`);
  }
});
