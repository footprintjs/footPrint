/** What the home page, How it works and Features show comes from real runs. These tests hold them to it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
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
const { before, after } = oneByOne.get('the story of the order');
const afterTheEnd = oneByOne.get('after the end');
oneByOne.delete('after the end');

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

test('a picture that shows another run stops the build', async () => {
  const { shows, frames } = await placesOf();
  const right = Object.fromEntries(Object.entries(frames('default')).map(([name, { prints, lit }]) => [name, [prints, lit]]));
  shows('default', right);
  const [name] = Object.keys(right);
  const [ran, lit] = right[name];
  assert.throws(() => shows('default', { ...right, [name]: [ran + 1, lit + 1] }), /The picture "default" has/);
  assert.throws(() => shows('default', { ...right, [name]: [ran, lit - 1] }), /The picture "default" has/);
  assert.throws(() => shows('default', { ...right, elsewhere: 1 }), /has no frame for elsewhere/);
});

test('every picture is there by day and by night, in both formats', async () => {
  const there = new Set(await readdir(new URL('../src/model/pictures/', import.meta.url)));
  for (const scene of Object.keys(JSON.parse(await read('model/spots.json')))) {
    for (const light of ['day', 'night']) for (const kind of ['avif', 'webp']) {
      const name = `${scene}-${light}.${kind}`;
      assert.ok(there.delete(name), `${name} is missing`);
    }
  }
  assert.deepEqual([...there].filter((name) => /\.(avif|webp)$/.test(name)), [], 'no picture is left over');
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

/** `places.ts` reads JSON as the site's build does, so it is loaded with the same tools. */
async function placesOf() {
  const { register } = await import('../../node_modules/tsx/dist/esm/api/index.mjs');
  const stop = register({ tsconfig: fileURLToPath(new URL('../tsconfig.pages.json', import.meta.url)) });
  const places = await import(new URL('../src/model/places.ts', import.meta.url).href);
  await stop();
  return places;
}
