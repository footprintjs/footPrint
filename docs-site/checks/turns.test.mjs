/** The runway of the Features page: one line for all, first come, first served. Pure numbers, no page. That the turns are those of a real run is checked in pages.test.mjs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { queue } from '../src/turns/queue.ts';

let seed = 1;
const roll = (most) => { seed = (seed * 1664525 + 1013904223) % 4294967296; return Math.floor((seed / 4294967296) * most); };
/** What JavaScript would do with such a program: some turns of another request, and a flow of a few steps that makes so many events. */
function program(others, steps) {
  const [turns, inLine] = [[], ['flow', 'other']];
  let [now, left, ended] = [0, 0, false];
  const turn = (who, ms, events, step) => { turns.push({ who, from: now, to: (now += ms), events, left, ...(step && { step }) }); };
  let waits = 0; // the flow needs a few turns of the line before its next step is ready
  while (inLine.length) {
    const who = inLine.shift();
    if (who === 'flow') {
      if (ended) continue;
      if (waits) { waits -= 1; inLine.push('flow'); continue; }
      if (!steps.length) { if (inLine.length) inLine.push('flow'); else ended = true; continue; }
      const events = steps.shift();
      left += events;
      turn('flow', 2, events, `Step ${turns.length}`);
      if (!inLine.includes('notes')) inLine.push('notes');
      inLine.push('flow');
      waits = 2;
    } else if (who === 'other') {
      others -= 1;
      turn('other', 1, 0);
      if (others) inLine.push('other');
    } else {
      const events = Math.min(2, left);
      left -= events;
      turn('notes', events, events);
      if (left) inLine.push('notes');
    }
  }
  turn('timer', 1, 0);
  return { turns, result: now - 1 };
}
/** The turns of the real run, as they were on 27 December 2026. */
const REAL = { result: 22, turns: [['flow', 0, 2, 10, 10, 'Pack'], ['other', 2, 3, 0, 10], ['notes', 3, 5, 2, 8], ['other', 5, 6, 0, 8], ['notes', 6, 8, 2, 6], ['other', 8, 9, 0, 6], ['notes', 9, 11, 2, 4], ['other', 11, 12, 0, 4], ['notes', 12, 14, 2, 2], ['flow', 14, 16, 2, 4, 'Send'], ['other', 16, 17, 0, 4], ['notes', 17, 19, 2, 2], ['other', 19, 20, 0, 2], ['notes', 20, 22, 2, 0], ['timer', 22, 23, 0, 0]].map(([who, from, to, events, left, step]) => ({ who, from, to, events, left, ...(step && { step }) })) };
const DAYS = [REAL, ...Array.from({ length: 40 }, () => program(2 + roll(6), [2 + roll(9)]))];

test('every turn of the run is one stay on the runway, in the same order, and never two at once', () => {
  for (const { turns, result } of DAYS) {
    const { visits, opens, seconds } = queue(turns, result);
    assert.deepEqual(visits.flatMap(({ turn }) => turn ?? []), turns);
    visits.forEach(({ at, to }, i) => assert.ok(to > at && (i === 0 || at > visits[i - 1].to), `stay ${i}`));
    assert.ok(visits.at(-1).who === 'timer' && visits.at(-1).at > opens && visits.at(-2).to < opens && seconds > visits.at(-1).to);
  }
});

test('nobody jumps the line: one goes up only when the place in front is free, and who comes stands behind all others', () => {
  for (const { turns, result } of DAYS) {
    const { visits, moves } = queue(turns, result);
    const places = new Map([['flow', 0], ['other', 1]]);
    const stays = visits.filter(({ who }) => who !== 'timer');
    for (const now of [...new Set(moves.map(({ at }) => at))].sort((a, b) => a - b)) {
      while (stays.length && stays[0].at < now) assert.equal(places.get(stays.shift().who), 0, 'whoever has a turn is on the runway');
      for (const { who, to, comes } of moves.filter(({ at }) => at === now)) {
        assert.equal(places.get(who), { away: 0 }[to] ?? (comes ? undefined : to + 1), `${who} goes to ${to} at ${now.toFixed(2)}`);
        if (to === 'away') places.delete(who); else places.set(who, to);
      }
      assert.deepEqual([...places.values()].sort(), [...places.keys()].map((_, i) => i), `at ${now.toFixed(2)}: ${[...places]}`);
    }
    assert.deepEqual([places.size, stays.length], [0, 0], 'the line is empty at the end');
  }
});

test('turns that no line would give make no picture', () => {
  const { turns, result } = REAL;
  const other = (change) => () => queue(change(structuredClone(turns)), result);
  assert.throws(other((all) => { [all[1], all[2]] = [all[2], all[1]]; return all; }), /it is not the turn of notes/);
  assert.throws(other((all) => all.filter((_, i) => i !== 2)), /it is not the turn of other/);
  assert.throws(other((all) => [...all.slice(0, -1), { ...all.at(-1), from: 30 }]), /the timer does not come last/);
  assert.throws(other((all) => all.slice(0, -1)), /the timer does not come last/);
});
