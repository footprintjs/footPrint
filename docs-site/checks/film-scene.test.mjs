/** Plays both films without a screen: nothing is drawn, but everything is put where it is at each moment. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Scene, Texture } from 'three';
import * as home from '../src/flow-first/scene/scene.ts';
import { printed } from '../src/film/look.ts';
import { SOLE, TOES } from '../src/flow-first/scene/sky.ts';
import { walker } from '../src/flow-first/scene/walk.ts';
import { TRAILS } from '../src/flow-first/plan.ts';
import { T } from '../src/flow-first/script.ts';
import * as how from '../src/how-it-works/scene/scene.ts';
import { LAST } from '../src/how-it-works/script.ts';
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
/** Each film: the moments to look at, how fast the clock goes meanwhile, and how to put it on a table. */
const FILMS = [
  ['the home page film', every(0.1, T.end), 1, (scene) => home.parts(scene, runs())],
  [
    'How it works',
    every(0.02, LAST),
    12, // seconds a reader stays at each stop
    (scene) => {
      const play = how.parts(scene, run());
      return (at, clock) => play(at, clock, false);
    },
  ],
];

/** All the numbers that say how a thing looks now. */
const numbers = ({ position, rotation, scale, material, geometry, instanceMatrix }) => [
  ...position.toArray(),
  ...rotation.toArray().slice(0, 3),
  ...scale.toArray(),
  ...(material ? [material.opacity, material.emissiveIntensity ?? 0] : []),
  ...(material?.color?.toArray() ?? []),
  ...(material?.emissive?.toArray() ?? []),
  ...(geometry && geometry.drawRange.count !== Infinity ? [geometry.drawRange.start, geometry.drawRange.count] : []),
  ...(instanceMatrix?.array ?? []),
];
/** The things one can see now. */
function seen(one, all = []) {
  if (!one.visible) return all;
  if (one.material?.visible && one.material.opacity > 0.01 && one.geometry.drawRange.count > 0) all.push(one);
  for (const child of one.children) seen(child, all);
  return all;
}
const what = (one) => `${one.type} ${one.id} at ${one.position.toArray().map((x) => x.toFixed(1))}`;

for (const [name, moments, pace, open] of FILMS) {
  test(`${name}: every number is there at every moment, and everything in it is seen at some moment`, () => {
    const scene = new Scene();
    const play = open(scene);
    const ever = new Set();
    for (const t of moments) {
      play(t, t * pace);
      scene.traverse((one) => assert.ok(numbers(one).every(Number.isFinite), `${what(one)}, at ${t.toFixed(2)}`));
      for (const one of seen(scene)) ever.add(one);
    }
    assert.ok(ever.size > 100);
    scene.traverse((one) => assert.ok(!one.material || ever.has(one), `nobody ever sees ${what(one)}`));
  });

  test(`${name}: a frame depends only on its time`, () => {
    const scene = new Scene();
    const play = open(scene);
    const frame = (t) => {
      play(t, 1);
      scene.updateMatrixWorld(); // a thing is also moved by the group it is in
      const picture = createHash('sha1');
      for (const one of seen(scene)) picture.update(`${one.id}:${numbers(one)}:${one.matrixWorld.elements};`);
      return picture.digest('hex');
    };
    const inOrder = moments.map(frame);
    const mixed = moments.map((_, n) => [(n * 0.618034) % 1, n]).sort(([a], [b]) => a - b);
    for (const [, n] of mixed) assert.equal(frame(moments[n]), inOrder[n], `at ${moments[n].toFixed(2)}`);
  });
}

test('the prints of a run stay: the first ones until the fix, the last ones until they rise and make the foot in the sky', () => {
  const scene = new Scene();
  const play = walker(scene, new Texture(), runs());
  const count = (t, kind) => {
    play(t, 0);
    return seen(scene).filter((one) => one[kind]).length;
  };
  assert.equal(count(T.fix, 'isMesh'), TRAILS.before.length);
  assert.equal(count(T.rerun - 0.2, 'isMesh'), 0);
  assert.equal(count(T.rise, 'isMesh'), TRAILS.after.length);
  assert.equal(count(T.end, 'isMesh'), 0);
  assert.equal(count(T.end, 'isSprite'), SOLE.length + TOES.length);
});

test('words are written once, and once more when their font comes late', async () => {
  const { fonts } = document;
  const write = async (comes) => {
    let times = 0;
    document.fonts = { check: () => comes === 'at once', load: () => (comes === 'late' ? Promise.resolve([]) : Promise.reject(new Error('no network'))) };
    const map = printed({}, '600 38px Inter', () => { times += 1; });
    const { version } = map;
    await new Promise((done) => setTimeout(done, 0));
    return { times, again: map.version > version };
  };
  assert.deepEqual(await write('at once'), { times: 1, again: false });
  assert.deepEqual(await write('late'), { times: 2, again: true });
  assert.deepEqual(await write('never'), { times: 1, again: false });
  document.fonts = fonts;
});
