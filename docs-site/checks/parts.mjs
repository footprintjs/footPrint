/**
 * Makes every part of the pages that runs a flow, and prints them: `node checks/parts.mjs one-by-one` or `at-once`.
 * The site makes them at once. `pages.test.mjs` compares the two.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { register } from '../../node_modules/tsx/dist/esm/api/index.mjs';

register({ tsconfig: fileURLToPath(new URL('../tsconfig.pages.json', import.meta.url)) });
const load = (path) => import(new URL(`../src/${path}`, import.meta.url).href);
const { flowChart, FlowChartExecutor } = await load('../../src/index.ts');
const { record } = await load('order/record.ts');
const { fixed } = await load('order/fixed.ts');
const { FILM_PRICES } = await load('how-it-works/goods.ts');
const { aside, together } = await load('kinds/charts.ts');
const { clock, time } = await load('kinds/clock.ts');
const { said } = await load('kinds/said.ts');
const { KINDS } = await load('kinds/kinds.ts');
const { SHAPES } = await load('shapes/shapes.ts');
const { flown } = await load('flight/run.ts');
const { told } = await load('flight/translate.ts');
const { own } = await load('flight/alarm.ts');
const { firstPicture } = await load('first/first-picture.ts');
const { notes } = await load('recorders/notes.ts');
const { race } = await load('recorders/race.ts');
const { heard } = await load('recorders/hooks.ts');
const { recorded } = await load('long-order/run.ts');
const { line } = await load('turns/field.ts');
const { killed } = await load('features/killed.ts');
const { answer: story, reads } = await load('by-feature/samples/keep-secrets-out-of-the-notes.ts');
const { asIs } = await load('as-is/as-is.ts');
const pictures = readdirSync(new URL('../src/by-feature/pictures/', import.meta.url)).map((file) => file.replace(/\.ts$/, ''));
/** The real things of a picture. Here only their address counts. */
const things = Object.fromEntries(['plane', 'storm', 'recorder'].map((name) => [name, { src: `${name}.webp`, width: 100, height: 60 }]));

const PARTS = [
  ['the order, before and after the fix', async () => ({ before: await record([60, 40]), after: await record([60, 40], fixed) })],
  ['the order in How it works', () => record(FILM_PRICES)],
  ...KINDS.map(({ id }) => [`the kind "${id}"`, () => said(id)]),
  ...SHAPES.map(({ id, draw }) => [`the moving picture "${id}"`, draw]),
  ...pictures.map((slug) => [`the picture of "${slug}"`, async () => (await load(`by-feature/pictures/${slug}.ts`)).draw(things)]),
  ['four recorders', flown],
  ['the translator', told],
  ['the notes', notes],
  ...['inline', 'deferred', 'worker'].map((way) => [`the race, ${way}`, () => race(way)]),
  ['the hooks', async () => heard((await recorded()).calls.all)],
  ['one line for all', line],
  ['the file while a step is at work', killed],
  ['the story without its secret', () => ({ lines: story.lines, reads })],
  ['the first flow', firstPicture],
  ['the algorithm as the app', () => asIs(readFileSync(new URL('../src/first/first.ts', import.meta.url), 'utf8'))],
];
/** For how many milliseconds something is still at work when the run itself has ended. All runs share one clock, so only a run on its own can tell. */
async function after(chart) {
  let ended = 0;
  await time.run(() => new FlowChartExecutor(chart).run().finally(() => { ended = time.now; }));
  return time.now - ended;
}
/** What the alarm of the page calls out while one step runs: a broken one, once and in two tries, and one that works. */
async function alarm(step, attempts) {
  const calls = [];
  const executor = new FlowChartExecutor(flowChart('Send', step, 'send').retry({ attempts }).build());
  executor.attachFlowRecorder(own(({ message }) => void calls.push(message)));
  await executor.run().catch(() => {});
  return calls.length;
}
/** A recorder that takes `long` ms for each of the 40 events of one step: how many notes are there when the result is, and how long its first turn was. */
async function pile(long) {
  const own = clock();
  const notes = [];
  const chart = flowChart('Pack', async (scope) => {
    for (let thing = 1; thing <= 40; thing += 1) scope.packed = thing;
    for (let i = 0; i < 3; i += 1) { await null; notes.push('other'); }
  }, 'pack').build();
  const executor = new FlowChartExecutor(chart);
  executor.attachScopeRecorder({ id: 'slow', onWrite: () => { notes.push('note'); own.work(long); } }, { delivery: 'deferred' });
  let ready = 0;
  await own.run(() => executor.run().then(() => { ready = notes.filter((one) => one === 'note').length; }));
  return { ready, first: notes.indexOf('other', notes.indexOf('note')) - notes.indexOf('note'), last: notes.length - 1 - notes.lastIndexOf('other') };
}
/** A picture is a function of its time, so it is asked for a few moments. */
const flat = (_, value) => (value?.frames && typeof value.at === 'function' ? { ...value, at: [0, 0.5, 1].map((u) => value.at(u * value.seconds)) } : value);
const made = [];
if (process.argv[2] === 'at-once') made.push(...(await Promise.all(PARTS.map(async ([name, make]) => [name, await make()]))));
else {
  for (const [name, make] of PARTS) made.push([name, await make()]);
  made.push(['a long pile', { quick: await pile(1), slow: await pile(4) }]);
  const breaks = () => { throw new Error('the courier does not answer'); };
  made.push(['the alarm', { once: await alarm(breaks, 1), twice: await alarm(breaks, 2), works: await alarm(() => {}, 2) }]);
  made.push(['after the end', { aside: await after(aside), together: await after(together) }]);
}
process.stdout.write(JSON.stringify(made, flat));
