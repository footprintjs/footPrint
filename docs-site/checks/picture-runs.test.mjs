/** The pictures of the home page and of Features are drawn from real runs. This runs footprintjs from its source, as the site does. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { register } from '../../node_modules/tsx/dist/esm/api/index.mjs';

register({ tsconfig: fileURLToPath(new URL('../tsconfig.film.json', import.meta.url)) });
const load = (path) => import(new URL(`../src/${path}`, import.meta.url).href);
const { SHAPES } = await load('shapes/shapes.ts');
const { plugged } = await load('listen/plugged.ts');
const { hands } = await load('listen/hands.ts');
const { firstPicture } = await load('first/first-picture.ts');
const { street } = await load('street/street.ts');
const { tape } = await load('shapes/tape.ts');
const { orderFlow } = await load('street/order.ts');
const { books } = await load('features/books.ts');
const { line } = await load('turns/line.ts');
const { box } = await load('box/box.ts');
const draw = await load('box/draw.ts');
const { Track } = await load('motion/track.ts');

/** Every part of the two pages that runs a flow. */
const PARTS = [
  ...SHAPES.map(({ id, draw: one }) => [id, one]),
  ['the plugged run', () => plugged({ total: 149 })],
  ['one pair of hands', hands],
  ['the first flow', firstPicture],
  ['the street', async () => street(await tape(orderFlow(), { answer: 'Yes' }))],
  ['the notebooks', books],
  ['one line', line],
  ['a flow you can hold', async () => {
    const real = await box();
    return [real, draw.secret(real.secret), draw.time(real.time), draw.tool(real.tool), draw.diagram(real.drawing), draw.killed(real.killed), draw.back(real.back)];
  }],
];
/** All that a part gives to its page. A picture is a function of its time, so it is asked for a few moments. */
const flat = (part) => JSON.stringify(part, (_, value) => {
  if (value instanceof Map) return [...value];
  if (value instanceof Track) return value.numbers(value.end);
  if (value && typeof value === 'object' && typeof value.at === 'function' && 'frames' in value) return { ...value, at: [0, 0.5, 1].map((u) => value.at(u * value.seconds)) };
  return value;
});
const oneByOne = new Map();
for (const [name, make] of PARTS) oneByOne.set(name, flat(await make()));

test('the parts of a page are the same when they are made at the same time, as the site does it', async () => {
  const together = await Promise.all(PARTS.map(async ([name, make]) => [name, flat(await make())]));
  for (const [name, made] of together) assert.ok(made === oneByOne.get(name), `${name} is different`);
});

test('a picture with another order than its run stops the build', async () => {
  const run = await tape(orderFlow(), { answer: 'Yes' });
  const wrote = (step) => run.heard.findIndex(({ hook, id }) => hook === 'onWrite' && id.split('#')[0] === step);
  for (const [one, other] of [['stock', 'card'], ['wrap', 'insure'], ['each~0/pack', 'each~1/pack']]) {
    const heard = [...run.heard];
    const [a, b] = [wrote(one), wrote(other)];
    [heard[a], heard[b]] = [heard[b], heard[a]];
    assert.throws(() => street({ ...run, heard }), /"street" no longer agrees with its recorded run/, `${one} and ${other}`);
  }
});

test('under the street, the run tells its lines in its own order, and that it sent the thanks after the last word', async () => {
  const run = await tape(orderFlow(), { answer: 'Yes' });
  const { lines, picture } = street(run);
  const plain = (text) => text.trim().replace(/^\[[^\]]+\]: /, '').replace(/ in \d+ms(?= \(|\.)/, '');
  const told = run.said.map(({ text }) => plain(text));
  let last = -1;
  for (const [at, text] of lines) {
    const here = told.indexOf(text, last + 1);
    assert.ok(here > last, `at ${at} s: ${text}`);
    last = here;
  }
  const words = run.heard.filter(({ hook }) => hook === 'onToken').map(({ value }) => value);
  assert.deepEqual(words, ['Thank', 'you!']);
  const [sent] = lines.find(([, text]) => text.includes('shop.thanked'));
  const seen = (word, t) => {
    const [, style] = new RegExp(`style="([^"]*)"><g class="sign paper"><path[^>]*/><rect[^>]*/><text[^>]*>${word}</text>`).exec(picture.at(t));
    return Number(/opacity:([\d.]+)/.exec(style)?.[1] ?? 0) > 0.5;
  };
  for (const word of words) {
    assert.equal(seen(word, sent - 2.2), false, word);
    assert.ok([0.2, 0.6, 1, 1.4].some((before) => seen(word, sent - before)), `${word} comes before the thanks are sent`);
  }
});

test('the notebook of the attempts has the rows of its recorder, and no more', async () => {
  const { tries } = await books();
  const { said } = await tape(orderFlow(), { answer: 'Yes' });
  const attempts = said.filter(({ type }) => type === 'attempt').map(({ text }) => text);
  assert.equal(tries.tried.length, tries.count);
  assert.equal(tries.tried.length, attempts.length);
  assert.deepEqual(tries.tried.map(({ good }) => good), [false, true]);
  assert.deepEqual(tries.tried.map(({ text }) => text.split(' ')[1]), ['1', '2']);
});

test('the drawing of the killed program tells what its file has, and no more', async () => {
  const { killed } = await box();
  assert.deepEqual(killed.lines, [
    { kind: 'opened', of: '', tells: '' },
    { kind: 'commit', of: 'Order', tells: 'amount, card' },
    { kind: 'note', of: 'try 1', tells: 'ok' },
    { kind: 'commit', of: 'Charge', tells: 'paid' },
  ]);
  assert.deepEqual(killed.done, ['Order', 'Charge']);
});

test('two readers can ask the development server for a page at the same time', async () => {
  const { now } = performance;
  const twice = await Promise.all([...PARTS, ...PARTS].map(async ([name, make]) => [name, flat(await make())]));
  for (const [name, made] of twice) assert.ok(made === oneByOne.get(name), `${name} is different`);
  assert.equal(performance.now, now, 'the clock of the computer is no longer the one it was');
  const before = performance.now();
  await new Promise((done) => setTimeout(done, 5));
  assert.ok(performance.now() > before, 'the clock of the computer stands still');
});
