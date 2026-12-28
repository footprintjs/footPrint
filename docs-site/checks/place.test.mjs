/** Who turns the phone stays at the line they were reading, also inside a story that is as long as many windows. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { keepPlace } from '../src/film/place.ts';
import { stands } from '../src/flight/scroll.ts';
import { globals } from './globals.mjs';

const BAR = 64;
const [UPRIGHT, SIDE] = [[393, 660], [852, 330]];

/** A page of a few lines. How high each one is depends on the window. The second one is a story: its stage stands still under the bar. */
function page(t) {
  let [size, scrollY] = [UPRIGHT, 0];
  const events = new EventTarget();
  const HIGH = [() => 900, ([, high]) => high * 9, ([wide]) => 300_000 / wide, () => 4000];
  const topOf = (no) => HIGH.slice(0, no).reduce((sum, high) => sum + high(size), BAR);
  const lines = HIGH.map((high, no) => ({
    contains: () => false,
    getBoundingClientRect: () => { const top = topOf(no) - scrollY; return { top, height: high(size), bottom: top + high(size) }; },
  }));
  const stage = { get offsetHeight() { return size[1] - BAR; } };
  globals(t, {
    document: { createElement: () => ({ style: {}, get offsetWidth() { return size[0]; }, get offsetHeight() { return size[1]; } }), body: { appendChild: (one) => one } },
    getComputedStyle: () => ({ top: `${BAR}px` }),
    addEventListener: events.addEventListener.bind(events),
    ResizeObserver: class { observe() {} },
    get scrollY() { return scrollY; },
    scrollBy: ({ top }) => { scrollY += top; },
  });
  keepPlace({ getBoundingClientRect: () => ({ bottom: BAR, height: BAR }) }, lines, (line) => (line === lines[1] ? stage : null));
  return {
    at: () => scrollY,
    scroll: (to) => { scrollY = to; events.dispatchEvent(new Event('scroll')); },
    /** A browser tells about the new size first, and then that the page has been scrolled. */
    turn: (to) => { size = to; for (const name of ['resize', 'scroll']) events.dispatchEvent(new Event(name)); },
    /** Which part of the story the page has gone. */
    gone: () => (scrollY + BAR - topOf(1)) / (HIGH[1](size) - stage.offsetHeight),
    topOf,
  };
}
const near = (a, b) => Math.abs(a - b) < 1e-6;

test('a turned phone stays at the same moment of a story, and who turns it back is where they were', (t) => {
  for (const part of [0.05, 0.44, 0.97]) {
    const one = page(t);
    one.scroll(one.topOf(1) - BAR + part * (UPRIGHT[1] * 9 - (UPRIGHT[1] - BAR)));
    const before = one.at();
    one.turn(SIDE);
    assert.ok(near(one.gone(), part), `${part} became ${one.gone()}`);
    one.turn(UPRIGHT);
    assert.ok(near(one.at(), before), `${before} became ${one.at()}`);
  }
});
test('a line below the bar stays where it is in the window, and the top of the page stays the top', (t) => {
  const one = page(t);
  one.turn(SIDE);
  assert.equal(one.at(), 0);
  one.turn(UPRIGHT);
  one.scroll(one.topOf(3) - BAR);
  one.turn(SIDE);
  assert.ok(near(one.at(), one.topOf(3) - BAR));
});

test('the take-off and the flight say what stands still in them, and a flight that is cut in cards says its last one', (t) => {
  globals(t, { getComputedStyle: ({ position = 'static' }) => ({ position }) });
  /** The parts of a section by the name they are asked for. */
  const section = (parts) => ({ querySelectorAll: (names) => names.split(', ').flatMap((name) => parts[name] ?? []) });
  const [stage, panel, card] = [{ position: 'sticky' }, { position: 'sticky' }, { position: 'sticky' }];
  assert.equal(stands(section({ '.stage': stage })), stage);
  assert.equal(stands(section({ '.flight': panel, '.dials article:nth-child(3)': {} })), panel);
  assert.equal(stands(section({ '.flight': panel, '.dials article:nth-child(3)': card })), card);
  assert.equal(stands(section({ '.flight': {} })), undefined, 'less motion is asked for: nothing stands still');
});
