/** The run half of the home page: the paper plane, its take-off, the way of the run, who writes it down, and which moment a place on the page shows. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { board, times } from '../src/flight/board.ts';
import { bell, counter, needle, roll, ticks } from '../src/flight/dials.ts';
import { plane, PRINT } from '../src/flight/fold.ts';
import { momentAt, notches } from '../src/flight/notches.ts';
import { FRAME } from '../src/flight/photo.ts';
import { flies, FROM, goesOn, TO } from '../src/flight/race.ts';
import { hole, rings } from '../src/flight/chain.ts';
import { tail } from '../src/flight/tail.ts';
import { cloudAt, costsAt, COVER, DOWN, END, GONE, heightAt, HOLD, layout, noteAt, paperAt, SAYS, saysAt, SPEED } from '../src/flight/takeoff.ts';
import { flownWay, PLANS, pose } from '../src/flight/way.ts';
import { writes } from '../src/flight/writes.ts';

const RUN = { rests: [1, 2, 3, 6, 7, 8], walks: [3], start: 0.3, end: 9 };
const ALONE = [{ first: 0, from: 20, to: 940 }];
/** One recorder after the other: the first has three events, the second two, the last one. */
const LINE = [{ first: 0, from: 30, to: 300 }, { first: 3, from: 500, to: 700 }, { first: 5, from: 900, to: 950 }];

for (const [name, stretches] of [['side by side', ALONE], ['one after the other', LINE]]) {
  test(`recorders ${name}: every event has a place where it rests, and the run never goes back`, () => {
    const all = notches(RUN, stretches, 1000);
    assert.equal(all.length, RUN.rests.length + 2);
    all.forEach(([place], i) => {
      const moment = [RUN.start, ...RUN.rests, RUN.end][i];
      assert.equal(momentAt(all, place), moment);
      // a page that stops a little before or after this place shows the same whole moment
      const [before, after] = [all[i - 1]?.[0] ?? place, all[i + 1]?.[0] ?? place];
      assert.equal(momentAt(all, place - (place - before) * 0.1), moment);
      assert.equal(momentAt(all, place + (after - place) * 0.1), moment);
    });
    let last = 0;
    for (let place = -50; place <= 1050; place += 0.5) {
      const now = momentAt(all, place);
      assert.ok(now >= last, `at ${place}`);
      last = now;
    }
    assert.deepEqual([momentAt(all, -50), momentAt(all, 1050)], [RUN.start, RUN.end]);
  });
}

test('a walk to the next step gets more room than the next event', () => {
  const places = notches(RUN, ALONE, 1000).slice(1, -1).map(([place]) => place);
  const ways = places.slice(1).map((place, i) => place - places[i]);
  assert.ok(ways[2] > ways[0] * 1.5);
  for (const i of [1, 3, 4]) assert.ok(Math.abs(ways[i] - ways[0]) < 1e-9);
});

test('each recorder that has the place alone begins and ends with its own events', () => {
  const places = notches(RUN, LINE, 1000).slice(1, -1).map(([place]) => place);
  assert.deepEqual([places[0], places[2], places[3], places[4], places[5]], [30, 300, 500, 700, 900]);
});

const HELD = { at: [0, 0], size: 100, tip: 40, turn: -30, bank: -8, spin: 0 };
const points = ({ d }) => [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
/** The room that the paper takes in the picture: left, right, top, bottom. */
const room = (held) => { const all = plane(held).flatMap(points); const [x, y] = [all.map(([one]) => one), all.map(([, one]) => one)]; return [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)]; };

test('the two corners that are folded in hide the whole sign for the decision, with its line around it', () => {
  // folded twice, both edges of the sheet meet in the middle, as far from the nose as the sheet is wide from there to the corner
  const [LINE, MEET] = [0.02, Math.SQRT2];
  const { outline } = PRINT.find(({ fill }) => fill === '#8fbcf8');
  assert.ok(Math.max(...outline.map(([, along]) => along)) + LINE < MEET);
});

test('the flat sheet shows the whole plan, and the finished plane still a part of it', () => {
  const shapes = (fold) => ['#7ddfa9', '#ffb066', '#8fbcf8'].map((fill) => plane({ ...HELD, fold }).filter(({ colour, line }) => colour === fill && !line).length);
  assert.ok(shapes(0).every(Boolean));
  assert.ok(shapes(1)[0] > 0);
});

test('the paper folds without a jump, and it never gets larger', () => {
  let last = room({ ...HELD, fold: 0 });
  for (let fold = 0.002; fold <= 1; fold += 0.002) {
    const now = room({ ...HELD, fold });
    now.forEach((edge, i) => assert.ok(Math.abs(edge - last[i]) < 5, `edge ${i} at ${fold.toFixed(3)}: ${last[i]} to ${edge}`));
    last = now;
  }
  const [wide, small] = [0, 1].map((fold) => { const [a, b, c, d] = room({ ...HELD, fold }); return (b - a) * (d - c); });
  assert.ok(small < wide);
});

/** Windows below the bar at the top of the page, with the words as they stand there. */
const STAGES = {
  'a small phone': { wide: 320, high: 504, top: 225, side: 300, beside: false },
  'a phone': { wide: 390, high: 696, top: 212, side: 372, beside: false },
  'a tablet': { wide: 820, high: 1116, top: 176, side: 590, beside: false },
  'a phone on its side': { wide: 844, high: 326, top: 128, side: 527, beside: true },
  'a laptop': { wide: 1280, high: 696, top: 300, side: 610, beside: true },
  'a large screen': { wide: 1920, high: 1016, top: 340, side: 690, beside: true },
};
for (const [name, one] of Object.entries(STAGES)) {
  const stage = { ...one, notes: 9 };
  const plan = layout(stage);
  const { wide, high } = plan.cell;
  const all = (t) => plan.rows.map((_, i) => noteAt(stage, plan, i, t));
  /** Two pieces that are not much turned do not lie on each other. */
  const apart = (a, b, scale) => Math.abs(a.x - b.x) >= wide * scale * 0.9 || Math.abs(a.y - b.y) >= high * scale * 0.95;

  test(`the chain on ${name}: at the end every piece hangs in its place, in the window and off the words`, () => {
    const notes = all(END);
    notes.forEach((note, i) => {
      const [x, y, r] = plan.rows[i];
      [[note.x, x], [note.y, y], [note.r, r], [note.s, 1], [note.o, 1], [note.laid, 1]].forEach(([is, should]) => assert.ok(Math.abs(is - should) < 1e-6));
      assert.ok(x - wide / 2 >= 0 && x + wide / 2 <= stage.wide && y + high / 2 <= stage.high && y - high / 2 >= 0, `piece ${i} at ${x}, ${y}`);
      assert.ok(y - high / 2 >= stage.top || x - wide / 2 >= stage.side, `piece ${i} at ${x}, ${y} lies on the words`);
      notes.slice(0, i).forEach((other, k) => assert.ok(apart(note, other, 1), `pieces ${k} and ${i}`));
    });
    assert.equal(rings(notes.map((note) => ({ ...note, wide, high })), plan.sides).split('M').length - 1, notes.length - 1);
    const { at: [x, y], size } = paperAt(stage, plan, END);
    assert.ok(x - size > 0 && x + size * 0.9 < stage.wide && y > 0 && y + size * 0.9 < stage.high, `the plane at ${x}, ${y}`);
  });

  test(`the chain on ${name}: the pieces come one after the other, out of the plane, and none of them is loose`, () => {
    let last = 0;
    for (let t = GONE; t <= END; t += 0.02) {
      const notes = all(t);
      const there = notes.filter(({ o }) => o).length;
      assert.ok(there >= last && notes.slice(0, there).every(({ o, laid }) => o && laid === 1), `at ${t.toFixed(2)}`);
      if (there > last) { const { at: [x, y], size } = paperAt(stage, plan, t); assert.ok(Math.hypot(notes[there - 1].x - x, notes[there - 1].y - y) < size * 1.6, `piece ${there - 1} at ${t.toFixed(2)}`); }
      last = there;
    }
    assert.equal(last, 9);
  });

  test(`the usual way on ${name}: all notes lie on the heap, then all are sorted, and a cloud is there when they go`, () => {
    const heap = all(8.3);
    assert.ok(heap.every(({ x, y, o, laid }) => o === 1 && !laid && x > 0 && x < stage.wide && y > stage.top && y < stage.high));
    const sorted = all(GONE - 0.4);
    sorted.forEach((note, i) => {
      assert.equal(note.laid, 1);
      assert.ok(note.y - (high * note.s) / 2 >= stage.top && note.y + (high * note.s) / 2 <= stage.high);
      sorted.slice(0, i).forEach((other) => { assert.ok(apart(note, other, note.s)); assert.ok(note.y > other.y + 1 || note.x > other.x); });
    });
    const [none, most] = [costsAt(stage, 8.8), costsAt(stage, GONE - 0.4)];
    assert.deepEqual([none.o, none.round, none.holds, most.o, most.round, most.holds], [1, 0, 0, 1, 1, 9]);
    // what the second job takes lies beside the heap and off the words
    for (const [x, y, size] of plan.costs) assert.ok(x - size / 2 >= stage.wide * 0.3 && x + size / 2 <= stage.wide + 1 && y > 0 && y < stage.high && (stage.beside || y > stage.top), `at ${x}, ${y}`);
    assert.deepEqual([costsAt(stage, GONE).o, ...all(GONE).map(({ o }) => o)], Array(10).fill(0));
    for (const t of [DOWN, GONE]) { assert.equal(cloudAt(t).o, 1); assert.ok(Math.abs(cloudAt(t).passes) < 1e-6); }
  });

  test(`the take-off on ${name}: nothing jumps while the page is scrolled, and the paper stays above what lies below it`, () => {
    for (let t = 0.01 - HOLD; t < END; t += 0.01) {
      assert.ok(heightAt(stage, t) >= 2);
      // here the plane is outside of the window or in the cloud, and it goes to its next flight
      if (Math.abs(t - DOWN - 0.2) < 0.02 || Math.abs(t - GONE) < 0.02) continue;
      const [now, before] = [t, t - 0.01].map((at) => paperAt(stage, plan, at));
      assert.ok(Math.hypot(now.at[0] - before.at[0], now.at[1] - before.at[1]) < stage.wide * 0.05, `the plane at ${t.toFixed(2)}`);
      all(t).forEach((note, i) => { const old = noteAt(stage, plan, i, t - 0.01); assert.ok(!old.o || Math.hypot(note.x - old.x, note.y - old.y) < Math.max(stage.wide, stage.high) * 0.05, `note ${i} at ${t.toFixed(2)}`); });
    }
    for (const t of [DOWN + 0.19, DOWN + 0.2, GONE - 0.01, GONE]) { const { at: [x], size } = paperAt(stage, plan, t); assert.ok(x + size * 1.35 < 0 || x - size * 1.3 > stage.wide, `the plane at ${t} is at ${x}`); }
  });
}

test('each part of the take-off has its words, and never two at once', () => {
  assert.deepEqual([-HOLD, 3, 5, 7, 10, 11.6, END].map(saysAt), [-1, 0, -1, 1, 2, -1, 3]);
  SAYS.slice(1).forEach(([from], i) => assert.ok(from > SAYS[i][1]));
});

test('pale words are there only while neither a cloud nor the paper of the page is behind them', () => {
  for (let t = -HOLD; t < END; t += 0.01) {
    if (saysAt(t) < 0) continue;
    assert.ok(cloudAt(t).o < 0.2, `at ${t.toFixed(2)} the cloud covers ${cloudAt(t).o.toFixed(2)}`);
    assert.ok(COVER - (t + HOLD) * SPEED < 0.02, `at ${t.toFixed(2)}`);
  }
});

test('a ring goes through both of its pieces, near their edges', () => {
  const [a, b] = [{ x: 0, y: 0, r: 0, wide: 100, high: 40 }, { x: 10, y: 60, r: 0, wide: 100, high: 40 }];
  const [x, y] = hole(a, b, 0.4, 0.4);
  assert.ok(x > 40 && x < 50 && y > 12 && y < 20);
  assert.deepEqual(hole(a, { ...b, x: 200, y: 0 }, 0, 0).map(Math.round), [45, 0]);
});

const TIMES = { stays: [[1, 2], [3, 4], [5, 7]], storm: [5.5, 6], end: 9 };
test('the plane waits at every step, and the way behind it only gets longer', () => {
  for (const plan of Object.values(PLANS)) {
    TIMES.stays.forEach(([from, to], i) => {
      const [x, y] = plan.legs[i][3];
      for (const t of [from, to]) { const { at } = pose(plan, { ...TIMES, storm: [90, 91] }, t); assert.ok(Math.hypot(at[0] - x, at[1] - y) < 4); }
    });
    const long = [0, 2, 3, 4.6, 6, 8.9].map((t) => flownWay(plan, TIMES, t).length);
    assert.deepEqual([...long].sort((a, b) => a - b), long);
  }
});

test('in the flight each event hangs one more piece on the chain, right behind the plane and in order', () => {
  const drops = [0.5, 1.2, 1.6, 3.1, 3.6, 5.2, 5.6, 6.4];
  for (const plan of Object.values(PLANS)) {
    for (let t = 0; t < 9; t += 0.05) {
      const bits = tail(plan, TIMES, drops, t);
      assert.deepEqual(bits.map(({ s }) => s > 0), drops.map((when) => t > when));
      const there = bits.filter(({ s }) => s === 1);
      there.slice(1).forEach(({ x, y }, i) => { const far = Math.hypot(x - there[i].x, y - there[i].y); assert.ok(far > plan.plane * 0.25 && far < plan.plane * 0.75, `${far} at ${t}`); });
      const [newest, { at }] = [there.at(-1), pose(plan, { ...TIMES, storm: [90, 91] }, t)];
      if (newest) assert.ok(Math.hypot(newest.x - at[0], newest.y - at[1]) < plan.plane * 1.6, `the first piece at ${t}`);
    }
  }
});

test('the race: a plane stands still only while nothing of its run goes on, and it is there with the result', () => {
  const step = (from, to) => ({ what: 'step', from, to });
  const note = (from, to) => ({ what: 'note', from, to });
  const inline = { spans: [step(0, 2), note(2, 6), step(6, 7), note(7, 11), { what: 'wait', from: 11, to: 21 }], done: 21 };
  const worker = { spans: [step(0, 2), note(2, 6), step(2, 3), note(6, 10), { what: 'wait', from: 3, to: 13 }], done: 13 };
  assert.deepEqual(goesOn(inline), [[0, 2], [6, 7], [11, 21]]);
  assert.deepEqual(goesOn(worker), [[0, 13]]);
  const [slow, quick] = [inline, worker].map((run) => flies(run, (ms) => ms / 10, 5));
  assert.deepEqual([slow.stops.map(({ at }) => at), quick.stops], [[0.2, 0.7], []]);
  assert.equal(slow.way.look(0.21).x, slow.way.look(0.59).x);
  [[slow, 0, FROM], [slow, 2.1, TO], [quick, 1.3, TO]].forEach(([run, t, x]) => assert.ok(Math.abs(run.way.look(t).x - x) < 1e-6));
});

/** Two events of a run: one that is written at once, and one where the notes wait. */
const EVENTS = [{ at: 2, step: 'Charge', what: 'amount = 149' }, { at: 7, step: 'Charge', what: 'paid = true' }];
const notesAt = (...times) => times.map(([from, to]) => ({ what: 'note', hands: 1, from, to, of: '' }));
const when = (ms) => 0.5 + ms * 0.31;
const PENCIL = 'pencil.webp';
/** How far each line is uncovered, in the picture at the moment `t`. */
const open = (picture, t) => [...picture.at(t).matchAll(/<g data-m="\d+" style="([^"]*)"><rect class="empty"/g)].map(([, style]) => Number(/translate\((-?[\d.]+)px/.exec(style)?.[1] ?? 0));

test('a line is there only when the recorder has written it, and it is written in the time that the recorder took', () => {
  for (const [way, notes] of [['inline', notesAt([2, 6], [7, 11])], ['deferred', notesAt([3, 7], [7, 11])]]) {
    const picture = writes({ way, spans: notes, events: EVENTS }, when, 8, PENCIL);
    notes.forEach(({ from, to }, i) => {
      assert.equal(open(picture, when(from))[i], 0, `${way} ${i}: nothing at its begin`);
      const [half, all] = [open(picture, when((from + to) / 2))[i], open(picture, when(to))[i]];
      assert.ok(half > 20 && half < all - 20, `${way} ${i}: ${half} of ${all}`);
      assert.ok(all > EVENTS[i].what.length * 8, `${way} ${i}: all of it at its end`);
    });
    // the words are those of the run, and slips come only when the writing comes later
    const said = picture.at(5);
    for (const { what } of EVENTS) assert.ok(said.includes(what));
    assert.equal(said.includes('class="slip"'), way !== 'inline');
  }
  // nobody writes what has not happened yet
  assert.throws(() => writes({ way: 'inline', spans: notesAt([1, 5], [7, 11]), events: EVENTS }, when, 8, PENCIL));
});

test('the picture of the plane is as wide and as high as the plane that the page folds', async () => {
  const { width, height } = await sharp(new URL('../src/real/pictures/plane.webp', import.meta.url).pathname).metadata();
  assert.ok(Math.abs(width / height - FRAME.width / FRAME.height) < 0.01, `${width} x ${height}`);
});

/** What a small round sign draws, and the tracks of what moves in it. */
const drawn = (make) => { const tracks = []; const svg = make((track) => { tracks.push(track); return { 'data-m': tracks.length - 1, style: '' }; }); return { svg, tracks }; };
const WHEN = [1, 2.5, 4];
test('the number of a recorder is always how many things it has noted, and it has room for one digit', () => {
  const { svg, tracks: [rolls] } = drawn((add) => counter(add, WHEN.map((t, i) => [t, i + 1])));
  assert.deepEqual([...svg.matchAll(/<text[^>]*>(\d+)</g)].map(([, one]) => Number(one)), [0, 1, 2, 3]);
  // each digit stands 30 below the one before it
  for (const [t, count] of [[0, 0], [0.99, 0], [1.4, 1], [2.4, 1], [2.9, 2], [4.4, 3], [9, 3]]) assert.ok(Math.abs(rolls.look(t).y + 30 * count) < 1e-9, `${count} at ${t}`);
  assert.throws(() => drawn((add) => counter(add, [[1, 10]])), /no place for 10/);
});

test('the four signs move when their recorder hears something, and only then', () => {
  const [log, check, monitor, alarm] = [roll, ticks, needle].map((sign) => drawn((add) => sign(add, WHEN)).tracks).concat([drawn((add) => bell(add, 3)).tracks]);
  const still = (track, from, to) => { const [a, b] = [from, to].map((t) => track.look(t)); return ['y', 'r'].every((one) => Math.abs(a[one] - b[one]) < 1e-3); };
  for (const track of [log[0], monitor[0]]) {
    for (const [from, to] of [[0, 1], [1.3, 2.5], [2.8, 4], [4.3, 9]]) assert.ok(still(track, from, to), `it moves between ${from} and ${to}`);
    for (const t of WHEN) assert.ok(!still(track, t, t + 0.3), `nothing happens at ${t}`);
  }
  const seen = (track, ...times) => times.map((t) => Math.round(track.look(t).o * 1000) / 1000);
  check.forEach((tick, i) => assert.deepEqual(seen(tick, WHEN[i], WHEN[i] + 0.3, 9), [0, 1, 1]));
  const [waves, swings] = alarm;
  assert.ok(still(swings, 0, 3) && !still(swings, 3, 3.05) && still(swings, 3.7, 9));
  assert.deepEqual(seen(waves, 3, 3.2, 9), [0, 1, 1], 'one can see to the end that it rang');
});

test('the code of the alarm leaves room on its card for the red message below it', async () => {
  const [, code] = /\/\/ #region alarm\n([\s\S]*?) *\/\/ #endregion/.exec(await readFile(new URL('../src/flight/alarm.ts', import.meta.url), 'utf8'));
  const lines = code.trimEnd().split('\n').map((line) => line.slice(2));
  // the two numbers that flight.css is made for: more lines lie under the message, and longer ones are cut
  assert.ok(lines.length <= 6, `${lines.length} lines`);
  for (const line of lines) assert.ok(line.length <= 29, `too long: ${line}`);
});

test('the board shows an event in all shapes at nearly the same moment, only after its slip has fallen, and never two lines in one place', () => {
  const run = [30, 45, 35, 40].map((ms, i) => ({ step: `step ${i}`, ms, span: `span ${i}`, line: `line ${i}`, words: `words ${i}` }));
  const [tracks, { over, still, seconds }] = [new Map(), times(run)];
  // stands in for the sheet of a page: it keeps the tracks, to ask them for any moment
  const sheet = { picture: { seconds }, still, add: (track) => { const name = { 'data-m': tracks.size, style: '' }; tracks.set(name, track); track.numbers(seconds); return name; } };
  const { rows, stops, over: done } = board(run, sheet);
  const seen = (moves, t) => { const { o, sy } = tracks.get(moves).look(t); return o > 0 && sy > 0.02; };
  const from = (moves, t = 0) => { while (!seen(moves, t)) t += 0.01; return t; };
  run.forEach((_, i) => {
    const comes = rows.map((row) => from(row[i].moves));
    assert.ok(Math.max(...comes) - Math.min(...comes) < 0.25, `event ${i} comes to the three tools at ${comes}`);
    const { slip } = stops[i];
    const falls = from(slip);
    assert.ok(Math.min(...comes) >= falls + 0.3, 'a line is there before its slip');
    assert.ok(Math.max(...comes) < (stops[i + 1] ? from(stops[i + 1].slip) : over), 'a line is there before the next step ends');
  });
  for (const row of rows) for (let t = 0; t <= seconds; t += 0.01) assert.ok(row.filter(({ moves }) => seen(moves, t)).length <= 1, `two lines at ${t}`);
  for (const row of rows) assert.ok(seen(row.at(-1).moves, still), 'the page shows the last line before anything moves');
  assert.ok(tracks.get(done).look(over).o < 0.01);
  assert.ok(tracks.get(done).look(still).o > 0.99);
});
