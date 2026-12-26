/** The words of both films, and the timing and the invented parts of the one of the home page. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as how from '../src/how-it-works/script.ts';
import * as flow from '../src/flow-first/script.ts';
import * as plan from '../src/flow-first/plan.ts';
import * as cast from '../src/flow-first/cast.ts';
import { world } from '../src/flow-first/worlds.ts';
import { DAY, OLD_WAY } from '../src/film/palette.ts';
import { run, runs } from './film-run.mjs';

const rgbOf = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
const words = (beats) => beats.map(({ h, s, code = '' }) => `${h} ${s} ${code}`).join(' ');
test('the words of both films take their values from the runs', () => {
  assert.match(words(how.beats(run({ total: '777' }))), /adds them up: 777\..*because 777\./);
  const told = words(flow.beats(runs({ total: '61' })));
  assert.match(told, /in 5 days, because standard, because no rule matched, because the total was 61\./);
  assert.match(told, /The next order of 61 arrives tomorrow\./);
  const other = runs();
  other.before.steps[4].writes = [['ship', 'by boat']];
  other.before.steps[5].writes = [['arrives', 'in 9 days']];
  assert.match(words(flow.beats(other)), /in 9 days, because by boat,/);
});

test('each film accepts the runs it tells of, and refuses others', () => {
  assert.equal(how.agrees(run()).prices.length, 2);
  assert.throws(() => how.agrees(run({ express: false })), /the fork matched its rule and took Express/);
  assert.equal(flow.agrees(runs()).before.prices.length, 2);
  const { before, after } = runs();
  const sameDay = after.steps.map((one) => (one.stage === 'day' ? { ...one, writes: before.steps[5].writes } : one));
  for (const wrong of [
    runs({ total: '101' }), // not the order that is exactly 100
    runs({ before: { express: true } }), // the first run is not slow
    { before: { ...before, why: before.why.slice(1) }, after }, // the path back is shorter
    { before: { ...before, fork: { ...before.fork, matched: true } }, after }, // a rule matched in the slow run
    runs({ after: { express: false } }), // the fix changes nothing
    { before, after: { ...after, steps: sameDay } }, // it takes Express and is not faster
  ])
    assert.throws(() => flow.agrees(wrong), /no longer agrees/);
});

for (const [label, change] of [
  ['a step is missing', (one) => ({ ...one, steps: one.steps.filter(({ stage }) => stage !== 'note') })],
  ['somebody reads the note', (one) => ({ ...one, steps: one.steps.map((step) => (step.stage === 'day' ? { ...step, reads: [...step.reads, ['note', 'Thank you!']] } : step)) })],
  ['the walk back is shorter', (one) => ({ ...one, why: one.why.slice(1) })],
  ['the walk back no longer says where it stops', (one) => ({ ...one, gaps: [] })],
])
  test(`How it works refuses a run where ${label}`, () => assert.throws(() => how.agrees(change(run())), /no longer shows/));

test('the end of How it works names the libraries as the rest of the site does', () => {
  assert.deepEqual(how.OTHERS.map(([name]) => name), ['agentfootprint', 'HACI Footprint', 'VizFootprint', 'Flow Lens']);
});

test('the code shown in each box of the home page film is in that step of the chart', () => {
  const source = readFileSync(new URL('../src/order/order.ts', import.meta.url), 'utf8');
  const calls = source.split(/(?=\.add|flowChart<)/);
  const ids = Object.keys(plan.CODE);
  assert.equal(ids.length, plan.FILLS.length);
  for (const id of ids) {
    const call =
      calls.find((one) => one.startsWith(`.addFunctionBranch('${id}'`)) ??
      calls.find((one) => one.includes(`, '${id}')`));
    assert.ok(call, `order.ts has no step ${id}`);
    const [shown] = plan.CODE[id].split('…');
    assert.ok(call.includes(shown), `${id} does not say ${shown}`);
  }
});

test('the film shows the sign that the fix really changed', () => {
  // that nothing else is different is checked in pages.test.mjs
  const [before, after] = ['order', 'fixed'].map((name) => readFileSync(new URL(`../src/order/${name}.ts`, import.meta.url), 'utf8'));
  assert.ok(before.includes(plan.CHANGE.before) && !before.includes(plan.CHANGE.after));
  assert.ok(after.includes(plan.CHANGE.after) && !after.includes(plan.CHANGE.before));
});

test('the helper looks at one thing at a time, and all it looked at lands on the pile', () => {
  assert.equal(plan.reading(flow.T.read), undefined);
  plan.LOOKS.forEach((look, n) => {
    assert.ok(n === 0 || look.at >= plan.LOOKS[n - 1].at + plan.LOOKS[n - 1].long - 1e-9, `look ${n}`);
    assert.equal(plan.reading(look.at + look.long / 2).lit, 1);
    assert.ok(plan.reading(look.at + 0.0001).lit < 0.01);
    assert.ok(plan.landsAt(look) > look.at && plan.landsAt(look) < flow.T.turn);
  });
});

const ANSWER = plan.FILES.findIndex(([, ...lines]) => lines.some((line) => line.includes('total > 100')));
test('the piles hold what the film says they hold', () => {
  const part = (from, to) => plan.LOOKS.filter(({ at }) => at >= from && at < to).map(({ kind, n }) => `${kind} ${n}`);
  const { read, forget, dig, turn } = flow.T;
  const [session, next, live] = [part(read, forget), part(forget, dig), part(dig, turn)];
  assert.equal(session.length + next.length + live.length, plan.LOOKS.length);
  assert.ok(session.length > 0 && session.every((one) => one.startsWith('file')));
  assert.deepEqual(next, session.slice(0, next.length)); // the files again
  assert.ok(live.some((one) => one.startsWith('log')) && live.some((one) => one.startsWith('file')));
  // the sheet that holds the answer is read while building, but not found again when somebody asks why
  assert.ok(session.includes(`file ${ANSWER}`) && !live.includes(`file ${ANSWER}`));
  // the flow once for each session, the path, and the step that was opened
  assert.deepEqual(plan.FIRST_READ, ['the flow', 'the flow', 'the path', 'Set tier']);
  assert.equal(plan.FIRST_READ.filter((one) => one === 'the flow').length, plan.SCANS.length);
});

const MOST = 70; // steps of the table in a second: it hurries, but the eye can follow
test('the helper of the home page film is only ever sent forward in time, and never jumps', () => {
  plan.PATH.slice(1).forEach(([at, x, y, z], n) => {
    const [before, ...from] = plan.PATH[n];
    const far = Math.hypot(x - from[0], y - from[1], z - from[2]);
    assert.ok(at > before && far / (at - before) < MOST, `from ${before} to ${at}: ${far.toFixed(1)}`);
  });
  assert.ok(plan.PATH.at(-1)[0] <= flow.T.end);
});

test('each part of the home page film is over before the next one begins', () => {
  const { T } = flow;
  assert.ok(T.done < T.read && T.asks < T.dig && T.snap < T.turn);
  for (const box of plan.FILLS) {
    assert.ok(plan.risesAt(box) + 0.55 < T.first, `box ${box} does not stand yet when the pattern gets its name`);
    assert.ok(T.fill < plan.filledAt(box) && plan.filledAt(box) + 0.62 < T.built);
  }
  assert.equal(new Set(plan.FILLS).size, 7);
  // a new session begins between the fourth box and the fifth, and the flow is read again before it goes on
  assert.ok(plan.filledAt(plan.FILLS[3]) + 0.62 < plan.SCANS[1] && plan.SCANS[1] < plan.filledAt(plan.FILLS[4]));
  const last = (which) => plan.reaches(which, 5);
  assert.ok(last('before') < T.ask && T.ask < T.call);
  assert.ok(T.found < T.words && T.fix < T.shut && T.shut < T.rerun && last('after') < T.piles);
});

test('a run stands on its boxes in order, and the first one is walked back from the last box', () => {
  const rises = (list) => list.forEach((at, n) => assert.ok(n === 0 || at > list[n - 1]));
  rises([0, 1, 2, 3, 4, 5].map((box) => plan.reaches('before', box)));
  rises([0, 1, 2, 3, 6, 5].map((box) => plan.reaches('after', box)));
  const back = [5, 4, 3, 2, 1, 0].map((box) => plan.backAt(plan.boxAt(box)));
  rises(back);
  assert.equal(back.at(-1), flow.T.found);
  const { before, after } = plan.TRAILS;
  assert.ok(before.every(({ z }) => z === 0) && after.some(({ z }) => z === plan.BESIDE.z));
});

test('the beats of the home page film follow each other, and each has a still picture', () => {
  const beats = flow.beats(runs());
  beats.forEach((beat, n) => {
    assert.ok(beat.to > beat.from && (n === 0 || beat.from >= beats[n - 1].to), beat.name);
    assert.ok(beat.still >= beat.from && beat.still <= beat.to, beat.name);
  });
  assert.equal(new Set(beats.map(({ name }) => name)).size, beats.length);
});

test('a headline is cut between its sentences, and keeps every word in its place', () => {
  const cut = (h) => flow.sentences(h).map((words) => words.map(({ word }) => word).join(' '));
  assert.deepEqual(cut('One call. The path comes back.'), ['One call.', 'The path comes back.']);
  for (const { h } of flow.beats(runs())) {
    assert.equal(cut(h).join(' '), h);
    assert.deepEqual(flow.sentences(h).flat().map(({ n }) => n), h.split(' ').map((_, i) => i));
  }
});

test('the old way comes first, and its own sheets become the boxes of the flow', () => {
  const ids = flow.beats(runs()).map(({ id }) => id);
  assert.ok(ids.lastIndexOf('old') < ids.indexOf('turn') && ids.indexOf('turn') < ids.indexOf('first'));
  const { T } = flow;
  plan.FILES.forEach((_, sheet) => {
    assert.ok(plan.writtenAt(sheet) + plan.FLIES < T.read, `sheet ${sheet} is read before it is written`);
    const box = plan.boxOf(sheet);
    assert.ok(plan.tidyAt(sheet) >= T.turn);
    assert.ok(plan.tidyAt(sheet) + plan.TIDIES < plan.risesAt(box) + 0.13, `sheet ${sheet} goes before it has arrived`);
  });
  assert.deepEqual([...new Set(plan.FILES.map((_, sheet) => plan.boxOf(sheet)))].sort(), [...plan.FILLS].sort());
  // the sheet that does the work of a step goes to the box of that step
  const files = { add: 'order/total.ts', tier: 'order/tier.ts', note: 'mail/note.ts', pick: 'ship/pick.ts' };
  Object.keys(plan.CODE).forEach((id, n) => {
    const sheet = plan.FILES.findIndex(([, file]) => file === (files[id] ?? `ship/${id}.ts`));
    assert.equal(plan.boxOf(sheet), plan.FILLS[n], id);
  });
});

test('the two people never jump, and speak only while they are in the picture', () => {
  for (const [who, cues] of Object.entries(cast.CUES)) {
    cues.forEach(([when], n) => {
      if (n) assert.ok(when - cues[n - 1][0] > cast.MOVES - 1e-9, `${who} is still busy at ${when}`);
    });
    for (let t = 0; t < flow.T.end; t += 0.05) {
      const [a, b] = [cast.stands(who, t), cast.stands(who, t + 0.05)];
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 2.5 && Math.abs(a.mood - b.mood) < 0.6, `${who} at ${t.toFixed(2)}`);
    }
    let over = -Infinity;
    for (const [from, until] of Object.values(cast.SAYS[who])) {
      assert.ok(from >= over && until - from > 1.79, `${who} speaks too soon, or too short, at ${from}`);
      assert.ok(
        cast.THERE[who].some(([comes, goes]) => comes <= from && goes >= until - 0.2),
        `${who} is not there at ${from}`,
      );
      over = until;
    }
  }
});

test('each part of the home page film has its own place, and its words can be read there', () => {
  const beats = flow.beats(runs());
  const sky = (name) => world(beats.find((beat) => beat.name === name).still).sky.join();
  const skies = ['Vibe coding', 'It reads', 'Flow first', 'Live', 'Own the flow'].map(sky);
  assert.equal(new Set(skies).size, skies.length);
  const light = (rgb) =>
    rgb
      .map((part) => part / 255)
      .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4))
      .reduce((sum, part, i) => sum + part * [0.2126, 0.7152, 0.0722][i], 0);
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const [dark, bright] = [read('src/flow-first/flow-first.css'), read('src/film/film.css')];
  const times = Array.from({ length: Math.round(flow.T.end / 0.05) }, (_, n) => n * 0.05);
  for (const name of ['--ink', '--soft']) {
    const [night, day] = [dark, bright].map((css) => light(rgbOf(css.match(new RegExp(`${name}: (#[0-9a-f]{6})`))[1])));
    const seen = (t) => {
      const { sky, day: much } = world(t);
      const [low, high] = [much > 0.5 ? day : night, light(sky)].sort((a, b) => a - b);
      return (high + 0.05) / (low + 0.05);
    };
    for (const { still, name: beat } of beats) assert.ok(seen(still) >= 4.5, `${name}: ${beat}`);
    // only while the paper comes, and while the night comes, nothing can be read for a moment
    const hard = times.filter((t) => seen(t) < 4.5);
    assert.ok(hard.length * 0.05 <= 0.9, `${name} is hard to read for ${(hard.length * 0.05).toFixed(2)} s`);
    for (const t of hard) assert.ok(world(t).day > 0 && world(t).day < 1, `${name} at ${t.toFixed(2)}`);
  }
});

test('one can see which way it is without reading: the old way is dark and grey, flow first is a flowchart on yellow paper', () => {
  const strong = (rgb) => Math.max(...rgb) - Math.min(...rgb); // 0 is grey
  for (const { id, still, name } of flow.beats(runs())) {
    const { sky, glow, day } = world(still);
    if (id === 'start' || id === 'old') {
      assert.equal(day, 0, name);
      for (const one of [sky, glow]) assert.ok(strong(one) <= 20, name);
    }
    if (['turn', 'title', 'first', 'piles'].includes(id)) {
      const [r, g, b] = sky;
      assert.ok(day === 1 && r >= g && g - b >= 30 && b > 140, name);
    }
  }
  const { alarm, ...greys } = OLD_WAY;
  for (const [role, hex] of Object.entries(greys)) assert.ok(strong(rgbOf(hex)) <= 20, role);
  // the colours that most people know: green begins and ends, orange is a step, blue is a decision
  const first = (role) => { const [r, g, b] = rgbOf(DAY[role]); return r > g && g > b ? 'orange' : g > r && g > b ? 'green' : b > g && g > r ? 'blue' : 'none'; };
  assert.deepEqual(['ends', 'tile', 'fork'].map(first), ['green', 'orange', 'blue']);
});

test('the film marks the old way by its look, not only by its words', () => {
  const beats = flow.beats(runs()).filter(({ k }) => k);
  assert.ok(beats.some(({ id }) => id === 'old') && beats.some(({ id }) => id !== 'old'));
  for (const { id, k } of beats) assert.equal(id === 'old', k.startsWith('The old way'), k);
  assert.match(readFileSync(new URL('../src/flow-first/FlowFirst.astro', import.meta.url), 'utf8'), /class:list=\{\['way', \{ old: id === 'old' \}\]\}/);
});
