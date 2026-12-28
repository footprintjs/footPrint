/** The code behind the moving pictures of the home page. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Sheet } from '../src/motion/frames.ts';
import { Scene, drawing, seen, stay, under } from '../src/motion/iso.ts';
import { note } from '../src/motion/note.ts';
import { flight } from '../src/motion/plane.ts';
import { playPictures, plays } from '../src/motion/play.ts';
import { Track, ease, moment } from '../src/motion/track.ts';
import { globals } from './globals.mjs';

const WORLD = { near: '#111', far: '#222', top: '#333', left: '#444', right: '#555', edge: '#666' };
/** The same numbers in every run of the tests. */
const dice = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const ways = ['even', 'soft', 'out', 'in', 'back'];

/** A track that changes a few of its looks one after the other. */
function wanders(seed) {
  const looks = ['o', 'x', 'y', 's', 'sx', 'sy', 'r', 'line', 'pan'];
  const roll = dice(seed);
  const pick = (list) => list[Math.floor(roll() * list.length)];
  const track = new Track({ [pick(looks)]: Math.round(roll() * 100) / 100 });
  for (let at = 0, i = 0; i < 6; i += 1) {
    at = Math.round((at + roll()) * 10) / 10;
    const long = Math.round(1 + roll() * 9) / 10;
    track.to(at, long, { [pick(looks)]: Math.round(roll() * 100) / 100, [pick(looks)]: 1 }, pick(ways));
    at = Math.round((at + long) * 10) / 10;
  }
  return { track, seconds: Math.ceil(track.end) + 1 };
}

test('a way goes as cubic-bezier() goes in CSS', () => {
  const CSS = { even: [0, 0, 1, 1], soft: [0.45, 0, 0.25, 1], out: [0.16, 1, 0.3, 1], in: [0.7, 0, 0.84, 0], back: [0.34, 1.56, 0.64, 1] };
  for (const way of ways) {
    const [x1, y1, x2, y2] = CSS[way];
    // a point of the curve for each part of its length, without looking for one
    for (let k = 0; k <= 1; k += 0.01) {
      const on = (a, b) => 3 * a * k * (1 - k) ** 2 + 3 * b * k ** 2 * (1 - k) + k ** 3;
      assert.ok(Math.abs(ease(way, on(x1, x2)) - on(y1, y2)) < 1e-4, `${way} at ${on(x1, x2)}`);
    }
  }
});

test('the player shows a track as the track says it looks, at every moment', () => {
  const PLAIN = { transform: [0, 0, 0, 1, 1], translate: [0, 0] };
  const numbers = (property, css) => (css === 'none' ? PLAIN[property] : String(css).match(/-?\d+(?:\.\d+)?/g).map(Number));
  for (let seed = 1; seed <= 60; seed += 1) {
    const { track, seconds } = wanders(seed);
    const all = track.numbers(seconds);
    assert.ok(all.length > 0);
    for (let t = 0; t <= seconds; t += 0.05) {
      const said = Object.fromEntries(track.style(t).split(';').map((one) => one.split(':')).map(([name, css]) => [name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), css]));
      for (const one of all) {
        const { property, value } = moment(one, t * 1000);
        const should = numbers(property, said[property]);
        numbers(property, value).forEach((n, i) => assert.ok(Math.abs(n - should[i]) < 0.02, `seed ${seed}, ${property} at ${t.toFixed(2)}: ${value}, not ${said[property]}`));
      }
    }
  }
});

test('the player knows how long a thing stays as it is', () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const { track, seconds } = wanders(seed);
    for (const one of track.numbers(seconds)) {
      for (let ms = 0; ms <= seconds * 1000; ms += 70) {
        const { value, from, until } = moment(one, ms);
        if (from === until) continue; // it changes just now
        assert.ok(from <= ms && ms < until);
        const end = Math.min(until, seconds * 1000);
        for (const part of [0, 0.3, 0.999]) assert.equal(moment(one, from + (end - from) * part).value, value, `seed ${seed}, from ${from} to ${until}`);
      }
      assert.equal(moment(one, seconds * 1000).until, Infinity);
    }
  }
});

test('a track never goes back in time, and ends before its picture does', () => {
  assert.throws(() => new Track().to(2, 1, { x: 5 }).to(2.5, 1, { y: 5 }), /goes back in time: transform from 3 s to 2\.5 s/);
  assert.doesNotThrow(() => new Track().to(2, 1, { x: 5 }).to(2.5, 1, { o: 0 }));
  assert.throws(() => new Track().to(2, 1, { x: 5 }).numbers(2.9), /ends at 3 s, after its picture \(2\.9 s\)/);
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

/** The points of a path that has the commands of iso.ts: where each piece of it begins and ends. */
function points(d) {
  let [x, y, from] = [0, 0, [0, 0]];
  return [...d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)].map(([, letter, text]) => {
    const all = (text.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
    if (letter === 'z' || letter === 'Z') [x, y] = from;
    else if (letter === 'v') y += all[0];
    else [x, y] = letter === letter.toLowerCase() ? [x + all.at(-2), y + all.at(-1)] : all.slice(-2);
    if (letter === 'm' || letter === 'M') from = [x, y];
    return { letter, at: [x, y] };
  });
}

test('the top of a block is a rectangle on its place, and no side of a block has a transform', () => {
  const scene = new Scene(WORLD);
  scene.block([40, 20], 'Pack', { w: 120, d: 60, h: 14 }).works.push([1, 2]);
  const drawn = scene.done().at(1.5);
  const sides = [...drawn.matchAll(/<path class="(shade|left|right|top|lit)" ([^>]*)\/>/g)];
  assert.deepEqual(sides.map(([, kind]) => kind), ['shade', 'left', 'right', 'top', 'lit']);
  for (const [, kind, rest] of sides) assert.doesNotMatch(rest, /transform/, kind);
  // the round corners begin and end 11 before the point where two edges would meet
  const corners = new Set([[49, 30], [60, 19]].flatMap(([x, y]) => [[x, y], [-x, y], [x, -y], [-x, -y]]).map(String));
  const up = { shade: -7, top: 14, lit: 14 };
  for (const [, kind, rest] of sides.filter(([, kind]) => kind in up)) {
    const on = points(/d="([^"]+)"/.exec(rest)[1]).map(({ at: [x, y] }) => under(x, y + up[kind]).map(Math.round));
    assert.deepEqual(new Set(on.map(String)), corners, kind);
  }
});

test('somebody who goes back on foot leaves prints left and right in turns, with the toes ahead and the big toe inside, whatever the way', () => {
  for (const [ux, uy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [0.6, 0.8]]) {
    const scene = new Scene(WORLD);
    scene.block([-ux * 300, -uy * 300], 'Far');
    scene.back([[0, 0], [ux * 126, uy * 126]], 0);
    /** A point of the picture as somebody on the way sees it: how far ahead, and how far to the right. */
    const seenFrom = ([x, y]) => { const [fx, fy] = under(x, y); return [fx * ux + fy * uy, fy * ux - fx * uy]; };
    const feet = [...scene.done().at(0).matchAll(/<path class="foot found" d="([^"]+)" data-m/g)].map(([, d]) => points(d)).sort((a, b) => seenFrom(a[0].at)[0] - seenFrom(b[0].at)[0]);
    assert.equal(feet.length, 6);
    feet.forEach(([middle, ...rest], i) => {
      const [ahead, right] = seenFrom(middle.at);
      assert.ok(Math.abs(ahead - 10.5 - i * 21) < 0.05 && Math.abs(right - (i % 2 ? 6 : -6)) < 0.05, `${ux}, ${uy}: ${i} at ${ahead}, ${right}`);
      const from = ([x, y]) => { const [a, r] = seenFrom([x, y]); return [a - ahead, r - right]; };
      const [heel, ...toes] = rest.filter(({ letter }) => letter === 'm').map(({ at }) => from(at));
      assert.equal(toes.length, 5);
      assert.ok(heel[0] < -6 && toes.every(([a]) => a > 3 && a < 11), `${ux}, ${uy}: heel ${heel}, toes ${toes}`);
      const inside = toes.map(([, r]) => (i % 2 ? -r : r));
      assert.ok(inside.every((r, n) => n === 0 || r < inside[n - 1]), `${ux}, ${uy}: ${inside}`);
    });
  }
});

test('on the way back each block is found when somebody comes to it, and stays found', () => {
  const scene = new Scene(WORLD);
  const [last, first] = [scene.block([300, 0], 'Last'), scene.block([0, 0], 'First')];
  const reached = scene.back([last, first], 1, { speed: 100, rests: 0.5 });
  assert.deepEqual(reached, [1, 4.5]);
  assert.deepEqual([last.found, first.found], [1, 4.35]);
  const greens = (t) => [...scene.done(0, 8).at(t).matchAll(/<g class="found" data-m="\d+" style="([^"]*)"/g)].map(([, style]) => !/hidden/.test(style));
  assert.deepEqual([0.9, 3, 7].map((t) => greens(t).filter(Boolean).length), [0, 1, 2]);
});

test('the plane is on a block as long as it stays there, in the air on its way, and its nose is ahead', () => {
  const posts = [{ at: [0, 0], comes: 0, leaves: 0, top: 0 }, { at: [150, 0], comes: 1, leaves: 2, top: 13 }, { at: [150, -150], comes: 3, leaves: 4, top: 13 }];
  const { over, lift, shade, nose } = flight(posts);
  for (const { at, comes, leaves, top } of posts.slice(1)) {
    for (const t of [comes + 1e-3, leaves - 1e-3]) {
      const [there, up, dark] = [over.look(t), lift.look(t), shade.look(t)];
      const [x, y] = seen(at);
      assert.ok(Math.hypot(there.x - x, there.y - y) < 1, `${t}: ${there.x}, ${there.y}`);
      assert.ok(Math.abs(up.y - dark.y) < 0.5 && Math.abs(up.y - seen([0, 8, top + 2])[1]) < 0.5, `it stands on its shadow at ${t}`);
    }
  }
  for (const t of [0.5, 2.5]) assert.ok(lift.look(t).y < -28 && Math.abs(shade.look(t).y) < 1, `it is in the air at ${t}`);
  assert.deepEqual([0.5, 1.2, 2.6, 3.9].map((t) => Math.round(nose.look(t).r)), [0, 0, -90, -90]);
});

test('a plane leaves one footprint on a block for each time it stays there, and a line on the floor that goes away', () => {
  const scene = new Scene(WORLD);
  const [a, b] = [scene.block([0, 0], 'A'), scene.block([200, 0], 'B')];
  scene.walk([[-100, 0], stay(a, 0.5), stay(b, 0.5), stay(a, 0.5), [-100, 0]], 0.1);
  assert.deepEqual([a.prints.length, b.prints.length], [2, 1]);
  const { at, seconds } = scene.done(0.5);
  const there = (t, kind) => [...at(t).matchAll(new RegExp(`class="${kind}[^"]*"[^>]*style="([^"]*)"`, 'g'))].filter(([, style]) => !/hidden/.test(style)).length;
  assert.deepEqual([there(0, 'foot'), there(seconds, 'foot'), there(0, 'trail'), there(seconds, 'trail')], [0, 3, 0, 0]);
  assert.ok(there(1.4, 'trail') > 3);
});

test('a sheet of notes is inside its picture, its lines come at their moments, and a line is text', () => {
  const scene = new Scene(WORLD);
  scene.block([0, 0], 'A');
  const foot = note(scene, [-180, -200], [{ text: '<b>first' }, [{ text: 'old', from: 1, struck: 2, to: 3 }, { text: 'new', from: 3.1 }]], { wide: 200, title: 'State' });
  assert.equal(foot, -200 + 24 + 2 * 17 + 8);
  const { at, place } = scene.done(1);
  const [x, y] = place(under(-180, -200));
  assert.ok(x >= 0 && y >= 0);
  assert.match(at(0), /&lt;b&gt;first/);
  const shown = (t) => [...at(t).matchAll(/<g class="" data-m="\d+" style="([^"]*)">.*?<text[^>]*>([^<]*)</g)].filter(([, style]) => !/hidden/.test(style)).map(([, , text]) => text);
  assert.deepEqual([0.5, 1.5, 4].map(shown), [[], ['old'], ['new']]);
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
  const all = JSON.parse(sheet.data).frames.slice(1).map(([opacity]) => (t) => Number(moment(opacity, t * 1000).value));
  for (let t = 0; t <= 9; t += 0.05) {
    const read = all.map((one) => one(t));
    assert.ok(read.filter((o) => o > 0.1).length <= 1, `at ${t.toFixed(2)}: ${read}`);
  }
  assert.deepEqual([1, 4, 7].map((t) => all.findIndex((one) => one(t) === 1)), [0, 1, 2]);
});

test('what cannot be seen in a drawing is hidden, and the words of the page never are', () => {
  const track = new Track({ o: 0 }).to(1, 1, { o: 1, x: 5 });
  const { at } = drawing(WORLD, [100, 100], 4, (follow) => `<g ${follow(track)}/>`);
  assert.deepEqual([0, 1.5, 2].map((t) => /style="([^"]+)"/.exec(at(t))[1].split(';')[0]), ['visibility:hidden', `opacity:${Math.round(ease('soft', 0.5) * 1000) / 1000}`, 'opacity:1']);
  assert.equal(new Sheet(wave(4, 1), 0).add(track).style, 'opacity:0;transform:none');
});

test('a line can be read before anything moves, or the build stops', () => {
  const lines = [[1, 'one'], [3, 'two']];
  assert.deepEqual(new Sheet(wave(9, 1), 2).lines(lines).map(({ moves }) => /opacity:1/.test(moves.style)), [true, false]);
  for (const still of [0.5, 1, 2.9]) assert.throws(() => new Sheet(wave(9, 1), still).lines(lines), /No line can be read at the still moment/);
});

test('a picture plays once enough of it is in the window, also one that is higher than the window', () => {
  assert.equal(plays(0, 600, 900), false);
  assert.equal(plays(80, 600, 900), false);
  assert.equal(plays(90, 600, 900), true);
  assert.equal(plays(350, 5000, 900), false);
  assert.equal(plays(360, 5000, 900), true); // 7% of it, and 40% of the window
});

/** As much of a browser as the player needs. The test says what is in the window, and when a frame is drawn. */
function browser(t, pictures, { calm = false } = {}) {
  const frames = [];
  const watchers = [];
  let now = 1000;
  // As in a browser, `cssText` is all that is set, and to set it takes everything else away.
  const thing = (m, still, drawn) => {
    const css = {};
    const set = [];
    const style = new Proxy(css, {
      get: (_, name) => (name === 'cssText' ? Object.entries(css).map(([one, value]) => `${one}:${value}`).join(';') : css[name]),
      set: (_, name, value) => {
        set.push(name);
        if (name !== 'cssText') css[name] = value;
        else {
          for (const one of Object.keys(css)) delete css[one];
          for (const one of value.split(';')) css[one.split(':')[0]] = one.split(':')[1];
        }
        return true;
      },
    });
    style.cssText = still;
    set.length = 0;
    return { css, set, dataset: { m: String(m) }, style, ...(drawn && { ownerSVGElement: {} }) };
  };
  const roots = pictures.map(({ seconds, tracks, drawn = false }) => {
    const things = tracks.map((track, m) => thing(m, `opacity:0.${m + 1}`, drawn));
    const marks = new Set();
    return Object.assign(new EventTarget(), {
      things, marks,
      querySelector: () => ({ textContent: JSON.stringify({ seconds, frames: tracks.map((track) => track.numbers(seconds)) }) }),
      querySelectorAll: () => things,
      toggleAttribute: (name, on) => (on ? marks.add(name) : marks.delete(name)),
    });
  });
  const button = Object.assign(new EventTarget(), { hidden: true, dataset: {}, lastElementChild: { textContent: '' } });
  const wish = Object.assign(new EventTarget(), { matches: calm });
  globals(t, {
    document: { querySelectorAll: (what) => (what === '[data-picture]' ? roots : [button]) },
    matchMedia: () => wish,
    requestAnimationFrame: (draw) => frames.push(draw),
    IntersectionObserver: class {
      constructor(say, { rootMargin }) { watchers.push({ say, far: rootMargin !== undefined }); }
      observe() {}
    },
  });
  playPictures();
  const draw = (ms) => { now += ms; for (const one of frames.splice(0)) one(now); };
  return {
    roots, button, frames,
    press: () => button.dispatchEvent(new Event('click')),
    /** The reader changes what they asked their computer for. */
    asks: (less) => { wish.matches = less; wish.dispatchEvent(new Event('change')); },
    /** So much of a picture that is 500 high is in a window of 900. */
    scroll: (root, seen) => watchers.find(({ far }) => !far).say([{ target: root, intersectionRect: { height: seen }, boundingClientRect: { height: 500 }, rootBounds: { height: 900 } }]),
    comes: (root, isIntersecting) => watchers.find(({ far }) => far).say([{ target: root, isIntersecting }]),
    /** One frame that comes after `ms`, and as many frames as it needs for a longer time. */
    draw,
    play: (ms) => { for (let left = ms; left > 0; left -= 100) draw(Math.min(left, 100)); },
  };
}
const fades = (at) => new Track({ o: 0 }).to(at, 1, { o: 1 }, 'even');

test('a picture plays while it is in the window, and only what changes just now is touched', (t) => {
  const page = browser(t, [{ seconds: 5, tracks: [fades(1), fades(3)] }]);
  const [{ things: [first, second] }] = page.roots;
  assert.equal(page.frames.length, 0, 'nothing runs before a picture is in the window');
  page.scroll(page.roots[0], 500);
  page.draw(0);
  assert.deepEqual([first.css.opacity, second.css.opacity], ['0', '0']);
  assert.deepEqual([...page.roots[0].marks], ['data-plays']);
  for (const one of [first, second]) one.set.length = 0;
  page.draw(600);
  assert.deepEqual([first.set.length, second.set.length], [0, 0], 'both rest');
  page.play(900);
  assert.equal(first.css.opacity, '0.5');
  assert.equal(second.set.length, 0, 'the second one still rests');
  page.play(1000);
  const touched = first.set.length;
  page.draw(500);
  assert.deepEqual([first.css.opacity, first.set.length], ['1', touched], 'the first one rests again');
  page.play(2000);
  assert.deepEqual([first.css.opacity, second.css.opacity], ['0', '0'], 'after its end it begins again');
  page.scroll(page.roots[0], 20);
  assert.deepEqual([first.css, second.css], [{ opacity: '0.1' }, { opacity: '0.2' }], 'out of the window it shows its still moment again');
  assert.deepEqual([...page.roots[0].marks], []);
  page.draw(100);
  assert.equal(page.frames.length, 0, 'nothing runs when no picture is in the window');
});

test('the player hides what cannot be seen in a drawing, and never hides a word of the page', (t) => {
  const page = browser(t, [{ seconds: 5, tracks: [fades(1)], drawn: true }, { seconds: 5, tracks: [fades(1)] }]);
  const now = () => page.roots.map(({ things: [{ css }] }) => [css.opacity, css.visibility]);
  for (const root of page.roots) page.scroll(root, 500);
  page.draw(0);
  assert.deepEqual(now(), [['0', 'hidden'], ['0', undefined]]);
  page.play(1500);
  assert.deepEqual(now(), [['0.5', ''], ['0.5', undefined]]);
});

test('the button stops and starts all pictures, and there is only one clock', (t) => {
  const page = browser(t, [{ seconds: 5, tracks: [fades(1)] }, { seconds: 7, tracks: [fades(2)] }]);
  const o = () => page.roots.map(({ things: [one] }) => one.css.opacity);
  assert.deepEqual([page.button.hidden, page.button.dataset.state], [false, 'playing']);
  for (const root of page.roots) page.scroll(root, 500);
  page.draw(0);
  page.play(1500);
  assert.deepEqual(o(), ['0.5', '0']);
  page.press();
  page.press();
  page.press();
  assert.equal(page.frames.length, 1);
  page.draw(10);
  assert.deepEqual([page.frames.length, page.button.dataset.state], [0, 'paused']);
  const stands = o();
  page.press();
  page.draw(60000);
  assert.deepEqual(o(), stands, 'they go on where they stood');
  page.play(1000);
  assert.deepEqual(o(), ['1', '0.51']);
  assert.equal(page.frames.length, 1);
});

test('a reader who asked for less motion sees the still moment until they press the button', (t) => {
  const page = browser(t, [{ seconds: 5, tracks: [fades(1)] }], { calm: true });
  page.scroll(page.roots[0], 500);
  assert.deepEqual([page.frames.length, page.button.dataset.state, page.roots[0].things[0].css], [0, 'paused', { opacity: '0.1' }]);
  page.press();
  assert.equal(page.frames.length, 1);
});

test('the pictures stop when the reader asks their computer for less motion, and start when they take it back', (t) => {
  const page = browser(t, [{ seconds: 5, tracks: [fades(1)] }]);
  page.scroll(page.roots[0], 500);
  page.draw(0);
  page.play(1500);
  page.asks(true);
  page.draw(100);
  assert.deepEqual([page.frames.length, page.button.dataset.state], [0, 'paused']);
  page.asks(false);
  assert.deepEqual([page.frames.length, page.button.dataset.state], [1, 'playing']);
});

test('pictures that the visitor has paused stay paused when that wish comes and goes', (t) => {
  const page = browser(t, [{ seconds: 5, tracks: [fades(1)] }]);
  page.scroll(page.roots[0], 500);
  page.draw(0);
  page.press();
  page.draw(100);
  page.asks(true);
  page.asks(false);
  assert.deepEqual([page.frames.length, page.button.dataset.state], [0, 'paused']);
  page.press();
  assert.deepEqual([page.frames.length, page.button.dataset.state], [1, 'playing']);
});

test('a picture goes on where it was when its page comes back from the background', (t) => {
  const page = browser(t, [{ seconds: 5, tracks: [fades(1)] }]);
  const [{ things: [one] }] = page.roots;
  page.scroll(page.roots[0], 500);
  page.draw(0);
  page.play(1500);
  page.draw(3_601_700); // no whole number of rounds
  assert.equal(one.css.opacity, '0.5');
  page.play(300);
  assert.equal(one.css.opacity, '0.8');
});

test('the code beside a picture that is far from the window does not scroll', (t) => {
  const page = browser(t, [{ seconds: 5, tracks: [fades(1)] }]);
  page.comes(page.roots[0], false);
  assert.deepEqual([...page.roots[0].marks], ['data-far']);
  page.comes(page.roots[0], true);
  assert.deepEqual([...page.roots[0].marks], []);
  assert.match(readFileSync(new URL('../src/motion/code.css', import.meta.url), 'utf8'), /\[data-far\] \.lit-code \{\s+overflow: hidden !important;/);
});

test('one moment of a picture stays, for a closer look', (t) => {
  const page = browser(t, [{ seconds: 5, tracks: [fades(1)] }]);
  page.scroll(page.roots[0], 500);
  page.roots[0].dispatchEvent(new CustomEvent('picture:to', { detail: 1.25 }));
  page.draw(100);
  page.draw(100);
  assert.equal(page.roots[0].things[0].css.opacity, '0.25');
});
