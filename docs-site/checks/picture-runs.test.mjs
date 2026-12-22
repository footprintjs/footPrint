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
    return [real, draw.secret(real.secret), draw.time(real.time), draw.tool(real.tool), draw.diagram(real.drawing), draw.crash(real.crash), draw.back(real.back)];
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

test('two readers can ask the development server for a page at the same time', async () => {
  const { now } = performance;
  const twice = await Promise.all([...PARTS, ...PARTS].map(async ([name, make]) => [name, flat(await make())]));
  for (const [name, made] of twice) assert.ok(made === oneByOne.get(name), `${name} is different`);
  assert.equal(performance.now, now, 'the clock of the computer is no longer the one it was');
  const before = performance.now();
  await new Promise((done) => setTimeout(done, 5));
  assert.ok(performance.now() > before, 'the clock of the computer stands still');
});
