/** What the home page, How it works and Features show comes from real runs. These tests hold them to it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { because, told, view } from '../src/how-it-works/view.ts';
import { KINDS } from '../src/kinds/kinds.ts';
import { region } from '../src/model/region.ts';

const read = (path) => readFile(new URL(`../src/${path}`, import.meta.url), 'utf8');
const parts = async (how) => {
  const { stdout } = await promisify(execFile)(process.execPath, [fileURLToPath(new URL('parts.mjs', import.meta.url)), how], { maxBuffer: 2 ** 26 });
  return new Map(JSON.parse(stdout));
};
const [oneByOne, atOnce] = await Promise.all([parts('one-by-one'), parts('at-once')]);
const { before, after } = oneByOne.get('the order, before and after the fix');
const afterTheEnd = oneByOne.get('after the end');
const pile = oneByOne.get('a long pile');
for (const name of ['after the end', 'a long pile']) oneByOne.delete(name);

test('the parts of the pages are the same when they are made at once, as the site does it', () => {
  assert.equal(atOnce.size, oneByOne.size);
  for (const [name, part] of oneByOne) assert.deepEqual(atOnce.get(name), part, `${name} is different`);
});

test('a flow on the side is still at work when the main one has ended', () => {
  assert.deepEqual(afterTheEnd, { aside: 40, together: 0 });
});

test('the fix of the story is one sign in one step, and nothing else', async () => {
  const code = (source) => source.slice(source.indexOf('export')).replace(/export const \w+/, 'export const it');
  const [wrong, right] = [code(await read('order/order.ts')), code(await read('order/fixed.ts'))];
  assert.notEqual(wrong, right);
  assert.equal(wrong.split('scope.total > 100').length, 2);
  assert.equal(wrong.replace('scope.total > 100', 'scope.total >= 100'), right);
});

test('the way to a step holds only what led to it', () => {
  assert.deepEqual(because(before, 'day#5').map(({ to }) => to), ['standard#4', 'pick#3', 'tier#1', 'add#0']);
  assert.deepEqual(because(before, 'pick#3').map(({ to }) => to), ['tier#1', 'add#0']);
  assert.deepEqual(because(before, 'note#2'), []);
});

test('the live part names the rule, or the default, and where the record ends', () => {
  assert.match(view(after, 'day#5'), /matched the rule “Premium order”/);
  assert.match(view(before, 'day#5'), /ran because no rule matched at <b>Pick shipping<\/b>, so it took the default/);
  assert.match(view(before, 'day#5'), /It stops at <b>Add up<\/b>/);
  assert.match(view(before, 'note#2'), /It read nothing/);
  assert.doesNotMatch(view(before, 'note#2'), /It stops at/);
});

test('the live part writes recorded text as text, never as markup', () => {
  const evil = '<img src=x onerror=alert(1)>"&';
  const run = structuredClone(before);
  run.steps[0].writes = [['total', evil]];
  run.steps[0].says = [evil];
  run.steps[0].state = [[evil, evil]];
  run.steps[0].name = evil;
  const html = view(run, 'add#0');
  assert.doesNotMatch(html, /<img/);
  assert.equal(html.split('&lt;img src=x onerror=alert(1)&gt;&quot;&amp;').length > 5, true);
});

test('a new basket says something new, also when it arrives on the same day', () => {
  assert.equal(told(before), 'The total is 100. 6 steps ran, and the order arrives in 5 days.');
  assert.equal(told(after), 'The total is 100. 6 steps ran, and the order arrives tomorrow.');
});

test('a pause and its answer count once, although two channels tell the recorder', () => {
  const count = new Map(oneByOne.get('the hooks').groups.flatMap(({ hooks }) => hooks.map(({ hook, count }) => [hook, count])));
  assert.deepEqual(['onPause', 'onResume', 'onError', 'onRunStart', 'onRunEnd', 'onAttempt', 'onStageRetry'].map((hook) => count.get(hook)), [1, 1, 0, 2, 1, 2, 1]);
});

test('the long order has every kind of flow in it', async () => {
  const order = await read('long-order/order.ts');
  for (const { name, call } of KINDS) assert.match(order, new RegExp(`\\b${call.replace('()', '')}\\b`), `${name} is missing`);
});

test('a region is cut from a source file without its indent, and a missing one stops the build', () => {
  const source = 'a();\n  // #region one\n  b(() => {\n    c();\n  });\n  // #endregion\nd();';
  assert.equal(region(source, 'one'), 'b(() => {\n  c();\n});');
  assert.throws(() => region(source, 'two'), /There is no region "two"/);
  assert.throws(() => region('// #region one\nb();', 'one'), /There is no region "one"/);
});

test('How it works says who gets a turn when, and so does its run', () => {
  const { turns, result, stats } = oneByOne.get('one line for all');
  const [notes, timers] = ['notes', 'timer'].map((one) => turns.filter(({ who }) => who === one));
  const count = (list) => list.reduce((sum, { events }) => sum + events, 0);
  assert.equal(count(notes), count(turns.filter(({ who }) => who === 'flow')), 'each event is written once');
  assert.equal(count(notes), 12);
  assert.equal(stats.drops, 0);
  assert.ok(notes.length > 2 && notes.every(({ from, to }) => to - from <= 2), 'the notes go back in the line after 2 ms');
  const between = turns.slice(turns.indexOf(notes[0]), turns.indexOf(notes.at(-1)));
  assert.ok(between.some(({ who }) => who === 'other') && between.some(({ step }) => step === 'Send'), 'others come in between');
  assert.ok(notes.at(-1).left === 0 && notes.at(-1).to <= result, 'nothing is left when the result is there');
  assert.deepEqual([timers.length, turns.at(-1).who], [1, 'timer']);
  assert.ok(timers[0].from >= result, 'the timer waits for an empty line');
});

test('a recorder finishes the note it is writing, and what is left at the end is written in one go before the result', () => {
  assert.deepEqual([pile.quick.first, pile.slow.first], [2, 1], 'notes in the first turn: two of 1 ms, or one of 4 ms');
  for (const { ready, last } of [pile.quick, pile.slow]) {
    assert.equal(ready, 40, 'every note is there when the result is');
    assert.ok(last > 20, 'nobody comes in between at the end');
  }
});

test('the algorithm and the app are one drawing, and the run on it is the recorded one', () => {
  const { wide, narrow, said } = oneByOne.get('the algorithm as the app');
  for (const { boxes, ways, size } of [wide, narrow]) {
    assert.deepEqual(boxes.map(({ name, shows, ran }) => [name, shows, ran]), [
      ['Start', 'total = 149', true], ['Set tier', 'tier = premium', true], ['Pick shipping', 'premium ✓', true],
      ['Express', 'ship = by air', true], ['Standard', undefined, false], ['Done', undefined, true],
    ]);
    assert.equal(ways.filter(({ ran }) => ran === undefined).length, 2, 'no footprints to Standard, and none from it');
    for (const [x, y] of [...boxes.map(({ at }) => at), ...ways.flatMap(({ points }) => points)]) assert.ok(x >= 0 && y >= 0 && x <= size[0] && y <= size[1]);
  }
  assert.match(said, /tier "premium" eq "premium" ✓, and chose Express/);
});

test('the rules of a film come after those that both films share', async () => {
  for (const sheet of ['flow-first/flow-first.css', 'how-it-works/how.css']) {
    const [first] = (await read(sheet)).replace(/\/\*[\s\S]*?\*\//g, '').trim().split('\n');
    assert.equal(first, "@import '../film/film.css';", sheet);
  }
  // a second way in would give it a file of its own, and nobody knows which file of a page is loaded first
  const files = (await readdir(new URL('../src/', import.meta.url), { recursive: true })).filter((file) => /\.(astro|ts|css|mdx?)$/.test(file));
  assert.ok(files.length > 100);
  const ways = [];
  for (const file of files) if (/import\b[^;]*film\.css['")]/.test(await read(file))) ways.push(file);
  assert.deepEqual(ways.sort(), ['flow-first/flow-first.css', 'how-it-works/how.css']);
});

test('the file holds the finished steps while the next one is at work', () => {
  const { killed } = oneByOne.get('the extras');
  assert.deepEqual(killed.done, ['Order', 'Charge']);
  assert.deepEqual(killed.lines.map(({ kind }) => kind), ['opened', 'commit', 'note', 'commit']);
});

test('the placeholder stands in every line of the story that would have the secret', () => {
  const { secret } = oneByOne.get('the extras');
  assert.match(secret.open.join(), /4242/);
  assert.doesNotMatch(secret.hidden.join(), /4242/);
});
