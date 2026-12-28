/** The film at the top of the home page: its words, its code, its places and its light. What it draws is played in film-scene.test.mjs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAINTS } from '../src/how-it-works/scene/palette.ts';
import * as plan from '../src/pop-up/plan.ts';
import { agrees } from '../src/pop-up/runs.ts';
import { KINDS } from '../src/pop-up/scene/cut.ts';
import { partOf, SAYS, STOPS, T, words } from '../src/pop-up/script.ts';
import { hex, light } from '../src/pop-up/worlds.ts';
import { runs } from './film-run.mjs';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
/** Every moment of the film, in steps that are much smaller than what happens in it. */
const MOMENTS = Array.from({ length: Math.round(T.end / 0.01) }, (_, i) => i / 100);

test('the words take their values from the runs', () => {
  const said = (one) => words(one).map(({ title, text }) => `${title} ${text}`).join(' ');
  assert.match(said(runs({ total: '61' })), /This order is exactly 61\. .*The next order of 61 goes express and arrives tomorrow\./);
  const other = runs();
  other.before.steps[1].writes = [['tier', 'plain']];
  other.before.steps[5].writes = [['arrives', 'in 9 days']];
  assert.match(said(other), /The order comes in 9 days, not tomorrow\..*This order is plain\..*It arrives in 9 days\. Why not tomorrow\?/);
});

test('the film accepts the runs it tells of, and refuses others', () => {
  assert.equal(agrees(runs()).before.prices.length, 2);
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
    assert.throws(() => agrees(wrong), /no longer agrees/);
});

test('the code on each box is the code of that step in order.ts', () => {
  const tight = (code) => code.replace(/\s+/g, '').replaceAll('scope.', '').replace(/,(?=[\])}])/g, '');
  const calls = read('order/order.ts').split(/(?=\.add|flowChart<)/);
  assert.deepEqual(Object.keys(plan.CODE).sort(), plan.HOUSES.map(({ id }) => id).sort());
  for (const { id, name, code } of plan.HOUSES) {
    const call = calls.find((one) => one.startsWith(`.addFunctionBranch('${id}'`)) ?? calls.find((one) => one.includes(`, '${id}')`));
    assert.ok(call, `order.ts has no step ${id}`);
    assert.ok(tight(call).replace('<Order>', '').startsWith(tight(code.split('…')[0])), `${code} is not how order.ts adds ${id}`);
    assert.ok(code.includes(`'${name}'`));
    for (const part of plan.CODE[id].join('').split('…')) assert.ok(tight(call).includes(tight(part)), `${id} does not say ${part}`);
  }
});

test('the one change is a sign in the step that has the fault', () => {
  // that nothing else is different is checked in pages.test.mjs
  const [before, after] = ['order', 'fixed'].map((name) => read(`order/${name}.ts`));
  const [old, now] = plan.CHANGE;
  assert.ok(before.includes(old) && !before.includes(now) && after.includes(now) && !after.includes(old));
  assert.deepEqual(Object.keys(plan.CODE).filter((id) => plan.CODE[id].join('').includes(old)), ['tier']);
});

test('each part has its words, never two at once, and whoever goes to a part sees its words', () => {
  assert.deepEqual([SAYS.length, STOPS.length], Array(2).fill(words(runs()).length));
  SAYS.forEach(([from, until], i) => assert.ok(until > from && (i === 0 || from >= SAYS[i - 1][1]), `part ${i}`));
  STOPS.forEach((stop, i) => assert.deepEqual(partOf(stop), { no: i, says: true }));
  // the words of a part stay for a while: a reader scrolls by them
  SAYS.slice(1, -1).forEach(([from, until], i) => assert.ok(until - from >= 0.4, `part ${i + 1} is there for ${(until - from).toFixed(2)}`));
});

test('the order is in each box when the story says so, and it never goes back', () => {
  const S = plan.FAR.standard;
  for (const id of ['add', 'tier', 'note', 'pick', 'day']) assert.ok(Math.abs(plan.walker(T[id], 0).far - S[id]) < 1e-6, id);
  assert.ok(Math.abs(plan.walker(T.way, 0).far - S.standard) < 1e-6);
  assert.deepEqual([plan.walker(T.there, 0), plan.walker(T.glad, 0)].map(({ way, far }) => [way, far]), [['standard', plan.LONG.standard], ['express', plan.LONG.express]]);
  for (const [from, until] of [[T.walks, T.there], [T.again, T.glad]]) {
    let last = plan.walker(from, 0).far;
    for (const t of MOMENTS.filter((one) => one >= from && one <= until)) {
      const { far, size } = plan.walker(t, 0);
      assert.ok(far >= last - 1e-9 && far - last < 4 + last * 0.2, `at ${t}: from ${last} to ${far}`);
      assert.ok(size >= 0 && size < 1.2);
      last = far;
    }
  }
});

test('a way goes through its boxes, and past the others', () => {
  for (const [way, ids] of [['standard', ['add', 'tier', 'note', 'pick', 'standard', 'day']], ['express', ['add', 'tier', 'note', 'pick', 'express', 'day']]]) {
    let last = -1;
    for (const id of ids) {
      const [far, { x, z }] = [plan.FAR[way][id], plan.houseOf(id)];
      const at = plan.on(way, far);
      assert.ok(Math.hypot(at.x - x, at.z - z) < 0.5 && far > last, `${way} misses ${id}`);
      last = far;
    }
    const other = plan.houseOf(way === 'express' ? 'standard' : 'express');
    for (let far = 0; far < plan.LONG[way]; far += 0.5) { const { x, z } = plan.on(way, far); assert.ok(Math.hypot(x - other.x, z - other.z) > other.wide); }
  }
});

test('the boxes stand on the sheet, and none of them on another', () => {
  const { wide, long, z: mid } = plan.SHEET;
  plan.HOUSES.forEach((one, i) => {
    assert.ok(Math.abs(one.x) + one.wide / 2 < wide / 2 && Math.abs(one.z - mid) + one.deep / 2 < long / 2, one.id);
    for (const other of plan.HOUSES.slice(0, i)) assert.ok(Math.abs(one.x - other.x) > (one.wide + other.wide) / 2 || Math.abs(one.z - other.z) > (one.deep + other.deep) / 2 + 1, `${one.id} and ${other.id}`);
  });
});

test('the walk back meets the steps that the record names, in its order, and not the note', () => {
  const { why } = runs().before;
  assert.deepEqual([...plan.BECAUSE], [why[0].from, ...why.map(({ to }) => to)].map((id) => id.split('#')[0]));
  assert.ok(!plan.BECAUSE.includes('note'));
  const S = plan.FAR.standard;
  let last = Infinity;
  for (const t of MOMENTS.filter((one) => one >= T.trace && one <= T.traced)) {
    const far = plan.traced(t);
    assert.ok(far <= last + 1e-9, `at ${t}`);
    last = far;
  }
  plan.BECAUSE.forEach((id, i) => {
    assert.ok(Math.abs(plan.traced(plan.landsAt(id)) - S[id]) < 1e-6, `the feet are not on ${id}`);
    assert.ok(i === 0 || plan.landsAt(id) - plan.landsAt(plan.BECAUSE[i - 1]) > 0.25, `no time to read the sign at ${plan.BECAUSE[i - 1]}`);
    // on a box they stand on its roof, and beside it they are in the air or on the road
    assert.ok(plan.over(S[id]).y > plan.houseOf(id).high && plan.over(S[id]).flies === 0);
  });
  assert.ok(plan.landsAt('add') < T.traced);
  let high = plan.over(S.day + 8).y;
  for (let far = S.day + 8; far > S.add; far -= 0.05) { const { y, flies } = plan.over(far); assert.ok(y >= 0 && flies >= 0 && flies <= 1 && Math.abs(y - high) < 0.75, `at ${far.toFixed(2)}: from ${high} to ${y}`); high = y; }
});

test('a box gets its colour with its code, and the road reaches it then', () => {
  const when = plan.BUILDS.map(plan.builtAt);
  assert.deepEqual([...when].sort((a, b) => a - b), when);
  assert.ok(when[0] > T.fills && when.at(-1) === T.filled);
  for (const id of plan.BUILDS) {
    assert.equal(plan.bright(id, plan.builtAt(id)), 0);
    assert.equal(plan.bright(id, plan.builtAt(id) + 0.16), 1);
    assert.equal(plan.stands(id, plan.builtAt(id)), 1, `${id} does not stand yet`);
  }
  for (const way of ['standard', 'express']) {
    let last = 0;
    for (const t of MOMENTS.filter((one) => one >= T.fills && one <= T.walks)) { const far = plan.laid(way, t); assert.ok(far >= last - 1e-9); last = far; }
    assert.equal(last, plan.LONG[way], `${way} is not ready when the order walks in`);
  }
});

test('a value that goes from mark to mark never goes past the next one', () => {
  let seed = 7;
  const roll = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  for (let round = 0; round < 200; round += 1) {
    let at = 0;
    const keys = Array.from({ length: 6 }, () => [(at += 0.05 + roll()), roll() * 40 - 20]);
    for (let i = 1; i < keys.length; i += 1) {
      const [[from, a], [until, b]] = [keys[i - 1], keys[i]];
      for (let u = 0; u <= 1; u += 0.05) {
        const now = plan.glide(keys, from + (until - from) * u);
        assert.ok(now >= Math.min(a, b) - 1e-9 && now <= Math.max(a, b) + 1e-9, `${now} is not between ${a} and ${b}`);
      }
    }
  }
});

const bright = (rgb) => rgb.map((part) => part / 255).map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)).reduce((sum, part, i) => sum + part * [0.2126, 0.7152, 0.0722][i], 0);
test('the words can be read whenever they are there', () => {
  const css = read('pop-up/pop-up.css');
  const [pale, dark] = [/\.pop-up \{ --say: (#[0-9a-f]{6})/, /by-day \{ --say: (#[0-9a-f]{6})/].map((one) => hex(css.match(one)[1]));
  for (const t of MOMENTS.filter((one) => partOf(one).says)) {
    const { behind, dark: day } = light(t);
    const [low, high] = [bright(day ? dark : pale), bright(behind)].sort((a, b) => a - b);
    assert.ok((high + 0.05) / (low + 0.05) >= 4.5, `at ${t}: ${((high + 0.05) / (low + 0.05)).toFixed(2)}`);
  }
});

test('the road goes to the right edge only in a window where the words stand beside the picture', () => {
  const css = read('pop-up/pop-up.css');
  /** Does a media rule apply in a window of this size? One rem is 16 pixels. */
  const applies = (rule, wide, high) => rule.split(',').some((one) => [...one.matchAll(/\((min|max)-(width|height): (\d+)rem\)|\((orientation): landscape\)/g)].every(([, edge, side, rem, turned]) => (turned ? wide >= high : edge === 'min' ? (side === 'width' ? wide : high) >= rem * 16 : (side === 'width' ? wide : high) <= rem * 16)));
  const ruleWith = (part) => css.slice(0, css.indexOf(part)).match(/@media ([^{]+)\{(?![\s\S]*@media)/)[1];
  const beside = ruleWith('--beside: 1');
  const atTheRight = ruleWith('.parts { right:');
  let low = 0;
  for (let wide = 300; wide <= 1300; wide += 10)
    for (let high = 240; high <= 900; high += 10) {
      if (!applies(atTheRight, wide, high)) continue;
      low += 1;
      assert.ok(applies(beside, wide, high), `${wide} by ${high}: the road is at the right, and the words stand above the picture`);
    }
  assert.ok(low > 1000, 'the rule applies somewhere');
});

test('one can see which way it is without reading: while the drawing is gone, all is grey', () => {
  const strong = (rgb) => Math.max(...rgb) - Math.min(...rgb); // 0 is grey
  STOPS.forEach((stop, i) => {
    const { grey, behind } = light(stop);
    const gone = i === 2 || i === 3;
    assert.equal(grey, gone ? 1 : 0, `part ${i}`);
    assert.equal(strong(behind) <= 20, gone, `part ${i}: ${behind}`);
  });
  const all = words(runs());
  assert.deepEqual([all[2].text.includes('The drawing is gone'), all[4].title], [true, 'What if the drawing stayed?']);
});

test('a step has the colour that most flowcharts give it, in both films: green begins and ends, orange is a step, blue is a decision', () => {
  const first = (color) => { const [r, g, b] = hex(color); return r > g && g > b ? 'orange' : g > r && g > b ? 'green' : b > g && g > r ? 'blue' : 'none'; };
  const known = ['green', 'orange', 'blue'];
  assert.deepEqual(['ends', 'tile', 'fork'].map((role) => first(PAINTS[role])), known);
  for (const side of [0, 1]) assert.deepEqual(['end', 'step', 'rule'].map((kind) => first(KINDS[kind][side])), known);
  assert.deepEqual(plan.HOUSES.map(({ id, kind }) => [id, kind]), [['add', 'end'], ['tier', 'step'], ['note', 'step'], ['pick', 'rule'], ['express', 'step'], ['standard', 'step'], ['day', 'end']]);
});
