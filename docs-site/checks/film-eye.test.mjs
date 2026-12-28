/** Asks the camera of the home page film where things are in the window. Nothing is drawn. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import * as plan from '../src/pop-up/plan.ts';
import { eye } from '../src/pop-up/scene/eye.ts';
import { SHOTS } from '../src/pop-up/scene/shots.ts';
import { STOPS, T } from '../src/pop-up/script.ts';

/** Windows with the words above the picture, from the smallest phone, and windows with the words beside it. The third number is how far the words go. */
const NARROW = [[320, 497], [320, 584], [360, 584], [375, 520], [390, 608], [390, 780], [430, 876], [740, 960], [768, 898], [1024, 1200]].flatMap(([w, h]) => [0.2, 0.3, 0.4].map((part) => [w, h, h * part]));
const WIDE = [[640, 304], [844, 334], [932, 380], [1024, 700], [1280, 664], [1440, 844], [1920, 944], [2560, 1300]].map(([w, h]) => [w, h, Math.max(22, w * 0.044) + Math.min(w * 0.33, 512)]);
/** What play.ts says of the part that the words leave free. */
const room = (w, h, words) => (w > h ? { x: words + 12, y: 14, wide: w - words - 36, tall: h - 24 } : { x: 6, y: words + 6, wide: w - 12, tall: Math.max(180, h - 60 - words - 12) });
const film = eye(SHOTS);
/** The picture at `t`: where in the window a place on the stage is, in pixels. */
function picture([w, h, words], t, clock = 0) {
  const free = room(w, h, words);
  film.resize(w, h, [free, free, free]);
  film.look(t, clock, [0, 0]);
  film.camera.updateMatrixWorld();
  return { w, h, free, seen: (place) => { const { x, y, z } = new Vector3(...place).project(film.camera); return { x: ((x + 1) / 2) * w, y: ((1 - y) / 2) * h, ahead: z < 1 }; } };
}
const name = ([w, h, words], t) => `${w}x${h}, words until ${Math.round(words)}, at ${t}`;

test('what it looks at is in the middle of the part that the words leave free', () => {
  for (const size of [...NARROW, ...WIDE])
    for (let t = 0; t < T.end; t += 0.13) {
      const { free, seen } = picture(size, t, t * 9);
      const { x, y } = seen(film.at.toArray());
      assert.ok(Math.abs(x - free.x - free.wide / 2) < 1 && Math.abs(y - free.y - free.tall / 2) < 1, `${name(size, t.toFixed(2))}: ${x.toFixed(1)}, ${y.toFixed(1)}`);
    }
});

test('it goes on without a jump, and never dives below the sheet', () => {
  for (const size of [[390, 780, 210], [1440, 844, 540]]) {
    let last;
    for (let t = 0; t < T.end; t += 0.01) {
      picture(size, t);
      const now = film.camera.position.clone();
      assert.ok(now.y > 0.8, `${name(size, t.toFixed(2))}: ${now.y.toFixed(2)} high`);
      assert.ok(!last || now.distanceTo(last) < 5, `${name(size, t.toFixed(2))}: it jumps ${last && now.distanceTo(last).toFixed(1)}`);
      last = now;
    }
  }
});

/** The corners of a box, on the sheet and at its roof. */
const box = (id, lies = false) => { const { x, z, wide, deep, high } = plan.houseOf(id); return [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => (lies ? [0] : [0, high]).map((y) => [x + (a * wide) / 2, y, z + (b * deep) / 2]))); };
const roof = (id) => { const { x, z, high } = plan.houseOf(id); return [[x, high, z]]; };
const all = plan.HOUSES.map(({ id }) => id);
/** The order, from its shoes to the top of its parcel. */
const order = (t) => { const { way, far } = plan.walker(t, 0); const { x, z } = plan.on(way, far); return [[x, 0.2, z], [x, 3, z]]; };
/** The customer behind the last box, from the feet to the hair. */
const customer = [[6.2, 0, -42.8], [6.2, 6, -42.8]];
/** The feet that walk back. */
const feet = (t) => { const far = plan.traced(t); const { x, z } = plan.on('standard', far); return [[x, plan.over(far).y, z]]; };
/** What each part speaks about, in the order of the story. */
const ABOUT = [
  roof('pick'), // the chart, larger than the window
  all.flatMap((id) => box(id, true)), // the whole drawing
  [[0, 3, 4]], // the heap
  [[-15, 0, 26], [-15, 11, 26]], // the customer in front of the heap
  [...box('tier'), ...box('note')], // the first boxes that stand up
  roof('tier'), // the box that gets its code
  order(T.tier),
  [...order(STOPS[7]), ...[-3, -0.4].map((x) => [x, 5.7, -13.5]), ...[1.7, 4.4].map((x) => [x, 4.1, -13.5])], // the order, and the words on both signs at the fork
  customer,
  feet(STOPS[9]),
  [-4.8, 4.8].flatMap((x) => [7.3, 11].map((y) => [plan.houseOf('tier').x + x, y, plan.houseOf('tier').z + 2])), // the rule above its box
  customer,
  all.map((id) => { const { x, z } = plan.houseOf(id); return [x, 0, z]; }), // the logo that the chart becomes
];

test('what a part of the story speaks about is in the window at its stop, whatever the size', () => {
  assert.equal(ABOUT.length, STOPS.length);
  for (const size of [...NARROW, ...WIDE])
    ABOUT.forEach((places, i) => {
      const { w, h, seen } = picture(size, STOPS[i]);
      for (const place of places) {
        const { x, y, ahead } = seen(place);
        assert.ok(ahead && x >= 0 && x <= w && y >= 0 && y <= h, `${name(size, STOPS[i].toFixed(2))}, part ${i}: ${x.toFixed(0)}, ${y.toFixed(0)}`);
      }
    });
});
