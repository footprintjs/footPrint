/** Plays both films without a screen: nothing is drawn, but everything is put where it is at each moment. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Scene } from 'three';
import { printed } from '../src/film/things.ts';
import * as how from '../src/how-it-works/scene/scene.ts';
import { LAST } from '../src/how-it-works/script.ts';
import { trails } from '../src/pop-up/plan.ts';
import { prints } from '../src/pop-up/scene/road.ts';
import { story } from '../src/pop-up/scene/story.ts';
import { T } from '../src/pop-up/script.ts';
import { run, runs } from './film-run.mjs';

// Words and patches of light are painted on a canvas. This one takes everything and paints nothing.
const pen = new Proxy(
  {},
  {
    get: (_, what) => (text) => (what === 'measureText' ? { width: text.length * 44 } : { addColorStop() {} }),
    set: () => true,
  },
);
globalThis.document = { createElement: () => ({ getContext: () => pen }), fonts: { check: () => true } };

const every = (step, end) => Array.from({ length: Math.floor(end / step) + 1 }, (_, n) => n * step);
/** A reader who scrolls slowly: 12 seconds for each part. */
const slowly = (end) => every(0.02, end).map((t) => [t, t * 12]);
/** Each film: the moments to look at, with the clock of what moves by itself, and how to put it on a table. */
const FILMS = [
  // at the top of the page an order walks round and round while the reader stays there
  ['the home page film', [...every(0.5, 40).map((clock) => [0, clock]), ...slowly(T.end)], (scene) => story(runs()).parts(scene)],
  [
    'How it works',
    slowly(LAST),
    (scene) => {
      const play = how.parts(scene, run());
      return (at, clock) => play(at, clock, false);
    },
  ],
];

const looks = ({ material }) => (Array.isArray(material) ? material : material ? [material] : []);
/** All the numbers that say how a thing looks now. */
const numbers = (one) => [
  ...one.position.toArray(),
  ...one.rotation.toArray().slice(0, 3),
  ...one.scale.toArray(),
  ...looks(one).flatMap(({ opacity, emissiveIntensity = 0, color, emissive }) => [opacity, emissiveIntensity, ...(color?.toArray() ?? []), ...(emissive?.toArray() ?? [])]),
  ...(one.geometry && one.geometry.drawRange.count !== Infinity ? [one.geometry.drawRange.start, one.geometry.drawRange.count] : []),
  ...(one.instanceMatrix ? [one.count, ...one.instanceMatrix.array.subarray(0, one.count * 16)] : []),
];
/** The things one can see now. */
function seen(one, all = []) {
  if (!one.visible) return all;
  if (looks(one).some(({ visible, opacity }) => visible && opacity > 0.01) && one.geometry.drawRange.count > 0 && one.count !== 0) all.push(one);
  for (const child of one.children) seen(child, all);
  return all;
}
const what = (one) => `${one.type} ${one.id} at ${one.position.toArray().map((x) => x.toFixed(1))}`;

for (const [name, moments, open] of FILMS) {
  test(`${name}: every number is there at every moment, and everything in it is seen at some moment`, () => {
    const scene = new Scene();
    const play = open(scene);
    const ever = new Set();
    for (const [t, clock] of moments) {
      play(t, clock);
      scene.traverse((one) => assert.ok(numbers(one).every(Number.isFinite), `${what(one)}, at ${t.toFixed(2)}`));
      for (const one of seen(scene)) ever.add(one);
    }
    assert.ok(ever.size > 100);
    scene.traverse((one) => assert.ok(!one.material || ever.has(one), `nobody ever sees ${what(one)}`));
  });

  test(`${name}: a frame depends only on its time`, () => {
    const scene = new Scene();
    const play = open(scene);
    const frame = ([t, clock]) => {
      play(t, clock);
      scene.updateMatrixWorld(); // a thing is also moved by the group it is in
      const picture = createHash('sha1');
      for (const one of seen(scene)) picture.update(`${one.id}:${numbers(one)}:${one.matrixWorld.elements};`);
      return picture.digest('hex');
    };
    const inOrder = moments.map(frame);
    const mixed = moments.map((_, n) => [(n * 0.618034) % 1, n]).sort(([a], [b]) => a - b);
    for (const [, n] of mixed) assert.equal(frame(moments[n]), inOrder[n], `at ${moments[n][0].toFixed(2)}`);
  });
}

test('the prints of the order lie behind it, stay for the walk back, and turn green under it', () => {
  const scene = new Scene();
  const play = prints(scene);
  const [ember, green] = ['b8430f', '0f9f5b'];
  const lie = (t) => {
    play(trails(t, 0));
    const colours = seen(scene).flatMap(({ count, instanceColor }) => Array.from({ length: count }, (_, i) => scene.children[0].material.color.clone().fromArray(instanceColor.array, i * 3).getHexString()));
    return { all: colours.length, ember: colours.filter((one) => one === ember).length, green: colours.filter((one) => one === green).length };
  };
  const walk = [T.walks, T.tier, T.pick, T.way, T.there].map((t) => lie(t).all);
  assert.deepEqual([...walk].sort((a, b) => a - b), walk);
  const all = lie(T.asked);
  assert.ok(walk[0] === 0 && all.all > 50 && all.ember === all.all);
  const half = lie((T.trace + T.traced) / 2);
  assert.ok(half.all === all.all && half.green > 10 && half.ember > 10);
  assert.ok(lie(T.traced).green > all.all * 0.8);
  assert.equal(lie(T.fills).all, 0, 'no prints before the first order');
  assert.equal(lie(T.end).all, 0);
});

test('words are written once, and once more when their font comes late', async () => {
  const { fonts } = document;
  const write = async (comes) => {
    let times = 0;
    document.fonts = { check: () => comes === 'at once', load: () => (comes === 'late' ? Promise.resolve([]) : Promise.reject(new Error('no network'))) };
    const map = printed({}, ['600 38px Inter'], () => { times += 1; });
    const { version } = map;
    await new Promise((done) => setTimeout(done, 0));
    return { times, again: map.version > version };
  };
  assert.deepEqual(await write('at once'), { times: 1, again: false });
  assert.deepEqual(await write('late'), { times: 2, again: true });
  assert.deepEqual(await write('never'), { times: 1, again: false });
  document.fonts = fonts;
});
