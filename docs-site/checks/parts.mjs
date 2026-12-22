/**
 * Makes every part of the pages that runs a flow, and prints them: `node checks/parts.mjs one-by-one` or `at-once`.
 * The site makes them at once. `pages.test.mjs` compares the two.
 */
import { fileURLToPath } from 'node:url';
import { register } from '../../node_modules/tsx/dist/esm/api/index.mjs';

register({ tsconfig: fileURLToPath(new URL('../tsconfig.pages.json', import.meta.url)) });
const load = (path) => import(new URL(`../src/${path}`, import.meta.url).href);
const { story } = await load('order/story.ts');
const { said } = await load('kinds/said.ts');
const { KINDS } = await load('kinds/kinds.ts');
const { plugged } = await load('recorders/plugged.ts');
const { notes } = await load('recorders/notes.ts');
const { race } = await load('recorders/race.ts');
const { heard } = await load('recorders/hooks.ts');
const { recorded } = await load('long-order/run.ts');
const { shown } = await load('how-it-works/shown.ts');
const { extras } = await load('features/extras.ts');
const { first } = await load('home/first.ts');

const PARTS = [
  ['the story of the order', story],
  ...KINDS.map(({ id }) => [`the kind "${id}"`, () => said(id)]),
  ['four recorders', () => plugged(149)],
  ['the notes', notes],
  ...['inline', 'deferred', 'worker'].map((way) => [`the race, ${way}`, () => race(way)]),
  ['the hooks', async () => heard((await recorded()).calls.all)],
  ['how it works', shown],
  ['the extras', extras],
  ['the first flow', async () => { const lines = []; await first((line) => lines.push(line)); return lines; }],
];
const made = [];
if (process.argv[2] === 'at-once') made.push(...(await Promise.all(PARTS.map(async ([name, make]) => [name, await make()]))));
else for (const [name, make] of PARTS) made.push([name, await make()]);
process.stdout.write(JSON.stringify(made));
