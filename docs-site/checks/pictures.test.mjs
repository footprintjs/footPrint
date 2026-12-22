/** The code behind the moving pictures of the home page and of Features. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { beats } from '../src/flow-first/script.ts';
import { Sheet } from '../src/motion/frames.ts';
import { Scene, drawing, seen, stay, under } from '../src/motion/iso.ts';
import { plays } from '../src/motion/play.ts';
import { around, region } from '../src/motion/regions.ts';
import { Track, keyframes } from '../src/motion/track.ts';
import { runs } from './film-run.mjs';

const WORLD = { near: '#111', far: '#222', top: '#333', left: '#444', right: '#555', edge: '#666' };
/** The same numbers in every run of the tests. */
const dice = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const numbers = (css) => String(css).match(/-?\d+(?:\.\d+)?/g).map(Number);

/** What a browser shows at the moment `t`, read from the keyframes and from nothing else. */
function shown(frames, seconds, t) {
  const { offset, easing, ...rest } = frames;
  const [[property, values]] = Object.entries(rest);
  const u = t / seconds;
  const next = Math.max(1, offset.findIndex((at) => at >= u - 1e-12));
  const [from, to] = [offset[next - 1], offset[next]];
  let k = to > from ? (u - from) / (to - from) : 1;
  const curve = easing[next - 1].match(/^cubic-bezier\((.*)\)$/);
  if (curve && k > 0 && k < 1) {
    const [x1, y1, x2, y2] = curve[1].split(',').map(Number);
    const on = (a, b, s) => 3 * a * s * (1 - s) ** 2 + 3 * b * s ** 2 * (1 - s) + s ** 3;
    let s = 0.5;
    for (let step = 0.25; step > 1e-9; step /= 2) s += on(x1, x2, s) < k ? step : -step;
    k = on(y1, y2, s);
  }
  const [a, b] = [numbers(values[next - 1]), numbers(values[next])];
  return { property, values: a.map((one, i) => one + (b[i] - one) * k) };
}
const styleOf = (track, t) =>
  Object.fromEntries(
    track.style(t).split(';').map((one) => {
      const [name, value] = one.split(':');
      return [name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), numbers(value)];
    }),
  );

test('a browser shows a track as the track says it looks, at every moment', () => {
  const looks = ['o', 'x', 'y', 'sx', 'sy', 'r', 'line', 'pan', 'open', 'ink'];
  const ways = ['even', 'soft', 'out', 'in', 'back'];
  for (let seed = 1; seed <= 60; seed += 1) {
    const roll = dice(seed);
    const pick = (list) => list[Math.floor(roll() * list.length)];
    const track = new Track({ [pick(looks)]: Math.round(roll() * 100) / 100 });
    for (let at = 0, i = 0; i < 6; i += 1) {
      at = Math.round((at + roll()) * 10) / 10;
      const long = Math.round(1 + roll() * 9) / 10;
      track.to(at, long, { [pick(looks)]: Math.round(roll() * 100) / 100, [pick(looks)]: 1 }, pick(ways));
      at = Math.round((at + long) * 10) / 10;
    }
    const seconds = Math.ceil(track.end) + 1;
    const all = track.numbers(seconds).map((one) => keyframes(one, seconds));
    assert.ok(all.length > 0);
    for (let t = 0; t <= seconds; t += 0.05) {
      for (const frames of all) {
        const { property, values } = shown(frames, seconds, t);
        const said = styleOf(track, t)[property];
        values.forEach((value, i) => assert.ok(Math.abs(value - said[i]) < 0.02, `${property} at ${t.toFixed(2)}: ${value}, not ${said[i]}`));
      }
    }
  }
});

test('a track never goes back in time, and ends before its picture does', () => {
  assert.throws(() => new Track().to(2, 1, { x: 5 }).to(2.5, 1, { y: 5 }), /goes back in time: transform from 3 s to 2\.5 s/);
  assert.doesNotThrow(() => new Track().to(2, 1, { x: 5 }).to(2.5, 1, { o: 0 }));
  assert.throws(() => new Track().to(2, 1, { x: 5 }).numbers(2.9), /ends at 3 s, after its picture \(2\.9 s\)/);
});

test('a track refuses a step that a browser would show in another way', () => {
  assert.throws(() => new Track().to(1, 1, { s: 2, sx: 3 }), /not with both in one step/);
  assert.throws(() => new Track().to(1, 1, { s: 2, sy: 3 }), /not with both in one step/);
  assert.doesNotThrow(() => new Track().to(1, 1, { sx: 2, sy: 3 }).to(2, 1, { s: 2 }));
});

test('a light is on in its times and off between them, and times that touch become one', () => {
  const light = Track.spans([[4, 5], [1, 2], [2.1, 3]]);
  const o = (t) => Math.round(light.look(t).o * 1000) / 1000;
  for (const t of [0, 0.99, 3.3, 3.99, 5.3]) assert.equal(o(t), 0, `off at ${t}`);
  for (const t of [1.2, 2, 2.05, 2.1, 3, 4.2, 5]) assert.equal(o(t), 1, `on at ${t}`);
});

test('a place on the floor and its point in the picture belong together', () => {
  for (const at of [[0, 0], [120, -40], [-33.5, 210]]) {
    const [x, y] = seen(at);
    under(x, y).forEach((value, i) => assert.ok(Math.abs(value - at[i]) < 1e-9));
  }
  assert.deepEqual(seen([0, 0, 25]), [0, -25]);
});

test('somebody who walks is at each place when it says so, and a block they stay on is lit', () => {
  const scene = new Scene(WORLD);
  const block = scene.block([300, 0], 'Pack');
  const reached = scene.walk([[0, 0], stay(block, 1.5), [300, 150]], 0.5, { speed: 150 });
  assert.deepEqual(reached.map((t) => Math.round(t * 1000) / 1000), [0.5, 2.5, 5]);
  assert.deepEqual(block.works.map((span) => span.map((t) => Math.round(t * 100) / 100)), [[2.38, 4]]);
});

test('every block and every sign is inside its picture, wherever it stands', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const roll = dice(seed);
    const scene = new Scene(WORLD, [320 + Math.round(roll() * 200), 240 + Math.round(roll() * 100)]);
    const blocks = Array.from({ length: 1 + Math.floor(roll() * 6) }, (_, i) =>
      scene.block([roll() * 600 - 300, roll() * 600 - 300, i % 2 ? roll() * 80 : 0], `Step ${i}`, { w: 40 + roll() * 120, d: 40 + roll() * 60, h: 6 + roll() * 20 }));
    const { size: [wide, high], place } = scene.done();
    for (const { at: [x, y, z = 0], w, d, top } of blocks) {
      for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        for (const up of [z, top]) {
          const [px, py] = place([x + (dx * w) / 2, y + (dy * d) / 2, up]);
          assert.ok(px >= 0 && px <= wide && py >= 0 && py <= high, `seed ${seed}: ${px.toFixed(1)}, ${py.toFixed(1)} in ${wide} x ${high}`);
        }
      }
    }
  }
});

test('nothing on the ground moves, and a name is written as text, never as markup', () => {
  const scene = new Scene(WORLD);
  scene.block([0, 0], '<img src=x>"&');
  const { ground, at } = scene.done();
  assert.doesNotMatch(ground, /data-m/);
  assert.doesNotMatch(at(0), /<img/);
  assert.match(at(0), /&lt;img src=x&gt;&quot;&amp;/);
  scene.add('ground', [0, 0], (follow) => `<path ${follow(new Track())}/>`);
  assert.throws(() => scene.done(), /Something moves on the ground/);
});

const wave = (seconds, things) =>
  drawing(WORLD, [100, 100], seconds, (follow) => Array.from({ length: things }, () => `<g ${follow(new Track().to(1, 1, { x: 9 }))}/>`).join(''));

test('all that moves in a part has its own number, also in a second drawing and in the words around it', () => {
  const [wide, narrow] = [wave(4, 3), wave(4, 2)];
  const sheet = new Sheet(wide, 0);
  assert.equal(sheet.also(narrow), 3);
  assert.equal(sheet.add(new Track().to(1, 1, { o: 0 }))['data-m'], 5);
  const numbered = (svg) => [...svg.matchAll(/data-m="(\d+)"/g)].map(([, n]) => Number(n));
  assert.deepEqual(numbered(wide.at(0)), [0, 1, 2]);
  assert.deepEqual(numbered(narrow.at(0, 3)), [3, 4]);
  const { seconds, frames } = JSON.parse(sheet.data);
  assert.deepEqual([seconds, frames.length], [4, 6]);
  assert.throws(() => sheet.also(wave(5, 1)), /Two drawings of one run have 4 s and 5 s/);
});

test('lines come one after the other, and only one of them can be read at a time', () => {
  const sheet = new Sheet(wave(9, 1), 4);
  sheet.lines([[0.5, 'one'], [3, 'two'], [6, 'three']]);
  const all = JSON.parse(sheet.data).frames.slice(1).map((one) => keyframes(one[0], 9));
  for (let t = 0; t <= 9; t += 0.05) {
    const read = all.map((frames) => shown(frames, 9, t).values[0]);
    assert.ok(read.filter((o) => o > 0.1).length <= 1, `at ${t.toFixed(2)}: ${read}`);
  }
  assert.deepEqual([1, 4, 7].map((t) => all.findIndex((frames) => shown(frames, 9, t).values[0] === 1)), [0, 1, 2]);
});

test('a line can be read before anything moves, or the build stops', () => {
  const lines = [[1, 'one'], [3, 'two']];
  assert.deepEqual(new Sheet(wave(9, 1), 2).lines(lines).map(({ moves }) => /opacity:1/.test(moves.style)), [true, false]);
  for (const still of [0.5, 1, 2.9]) assert.throws(() => new Sheet(wave(9, 1), still).lines(lines), /No line can be read at the still moment/);
});

test('a region is cut from a source file without its indent, and a missing one stops the build', () => {
  const source = 'a();\n  // #region one\n  b(() => {\n    c();\n  });\n  // #endregion\nd();';
  assert.equal(region(source, 'one'), 'b(() => {\n  c();\n});');
  assert.throws(() => region(source, 'two'), /There is no region "two"/);
  assert.throws(() => region('// #region one\nb();', 'one'), /There is no region "one"/);
});

test('the light on the code finds the whole call around a name', () => {
  const code = "flow\n  .add('Pack', (scope) => {\n    scope.box = [1];\n  }, 'pack')\n  .add('Send', send);";
  assert.deepEqual(around(code, "'Pack'"), [1, 3]);
  assert.deepEqual(around(code, "'Send'"), [4, 4]);
  assert.throws(() => around(code, "'Fly'"), /The code has no "'Fly'"/);
  assert.throws(() => around(code, 'flow'), /There are no brackets around "flow"/);
});

test('a picture plays once enough of it is in the window, also one that is higher than the window', () => {
  assert.equal(plays(0, 600, 900), false);
  assert.equal(plays(80, 600, 900), false);
  assert.equal(plays(90, 600, 900), true);
  assert.equal(plays(350, 5000, 900), false);
  assert.equal(plays(360, 5000, 900), true); // 7% of it, and 40% of the window
});

test('no part below the film has a class name that a card of the film has', () => {
  // each card of the film has the name of its part as its class, so a rule for that name would change the film too
  const cards = new Set(beats(runs()).map(({ id }) => id));
  const sheets = ['home', 'motion', 'first', 'listen', 'street', 'features'].flatMap((folder) => {
    const at = new URL(`../src/${folder}/`, import.meta.url);
    return readdirSync(at).filter((file) => file.endsWith('.css')).map((file) => [`${folder}/${file}`, readFileSync(new URL(file, at), 'utf8')]);
  });
  assert.ok(sheets.length >= 8 && cards.has('start'));
  for (const [file, css] of sheets) {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{};]+(?=\{)/g).filter((rule) => !rule.trim().startsWith('@'));
    const first = rules.flatMap((rule) => rule.split(',')).flatMap((one) => one.trim().match(/^(?:[a-z]+)?\.([\w-]+)/)?.[1] ?? []);
    assert.deepEqual(first.filter((name) => cards.has(name)), [], file);
  }
});
