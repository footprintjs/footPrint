/** The film of the home page goes where the reader scrolls, and rests after that. A browser made of a few plain objects plays it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { play } from '../src/pop-up/play.ts';
import { partOf, STOPS, T } from '../src/pop-up/script.ts';
import { light } from '../src/pop-up/worlds.ts';
import { globals } from './globals.mjs';

/** The bar at the top of the page, the window below it, and the section of the film. */
const [BAR, HIGH, LONG] = [64, 800, 20_000];
const [WORDS, RAIL] = [{ top: 20, high: 180, left: 24, wide: 400 }, 730];

function browser(t, { calm = false, beside = false } = {}) {
  const [frames, watchers, drawn, sizes] = [[], {}, [], []];
  let [now, top] = [1000, 0]; // the time, and how far the page is scrolled
  const watching = (name) => class {
    constructor(say) { watchers[name] = say; }
    observe() {}
  };
  /** A part of the page: its marks are its classes and its attributes. */
  const thing = (more = {}) => {
    const marks = new Map();
    const set = (name, on) => (on ? marks.set(name, true) : marks.delete(name));
    return Object.assign(new EventTarget(), {
      marks, dataset: {}, classList: { toggle: set }, toggleAttribute: set, style: { setProperty: (name, value) => marks.set(name, value) },
      setAttribute: (name, value) => marks.set(name, value), removeAttribute: (name) => marks.delete(name), getAttribute: (name) => marks.get(name) ?? null,
    }, more);
  };
  const [page, canvas, rail, pause] = [new EventTarget(), thing({ fades: 0, animate() { this.fades += 1; } }), thing({ offsetTop: RAIL, offsetHeight: 48 }), thing()];
  const stage = thing({ offsetHeight: HIGH, clientHeight: HIGH, clientWidth: beside ? 1440 : 390 });
  const cards = STOPS.map(() => thing({ offsetTop: WORDS.top, offsetHeight: WORDS.high, offsetLeft: WORDS.left, offsetWidth: WORDS.wide }));
  const stops = STOPS.map(() => thing());
  const root = thing({
    querySelector: (name) => ({ '.stage': stage, '.parts': rail, '.push': pause })[name],
    querySelectorAll: (name) => ({ '[data-say]': cards, '[data-stop]': stops })[name],
    getBoundingClientRect: () => ({ top: BAR - top, height: LONG }),
  });
  const wishes = { '(prefers-reduced-motion: reduce)': calm, '(hover: hover)': !calm };
  globals(t, {
    window: page,
    document: Object.assign(new EventTarget(), { hidden: false, fonts: new EventTarget() }),
    matchMedia: (wish) => ({ matches: wishes[wish] }),
    getComputedStyle: () => ({ top: `${BAR}px`, getPropertyValue: () => (beside ? ' 1' : ' 0') }),
    requestAnimationFrame: (draw) => frames.push(draw),
    ResizeObserver: watching('size'),
    IntersectionObserver: watching('window'),
    get scrollY() { return top; },
    scrollTo: ({ top: to }) => page.scroll(to),
    devicePixelRatio: 1, innerWidth: stage.clientWidth, innerHeight: HIGH + BAR,
  });
  page.scroll = (to) => { top = to; page.dispatchEvent(new Event('scroll')); };
  play(root, canvas, { end: T.end, stops: STOPS, partOf, light }, { resize: (...size) => sizes.push(size), draw: (at, clock, [right, down]) => drawn.push({ at, clock, right, down }), prepare: async () => {} });
  watchers.size();
  watchers.window([{ isIntersecting: true }]);
  return {
    root, stage, canvas, pause, cards, stops, drawn, sizes, watchers,
    scroll: page.scroll,
    /** The place on the page that belongs to a moment of the story. */
    placeOf: (at) => ((LONG - HIGH) * at) / T.end,
    now: () => drawn.at(-1),
    /** So many seconds of the page, 50 frames each. It gives how often the film was drawn in them. */
    pass: (seconds) => {
      const before = drawn.length;
      for (let i = 0; i < seconds * 50; i += 1) { now += 20; for (const one of frames.splice(0)) one(now); }
      return drawn.length - before;
    },
  };
}
const near = (a, b) => Math.abs(a - b) < 1e-3;
const marked = (list, name) => list.flatMap((one, i) => (one.marks.has(name) ? [i] : []));

test('the film goes where the reader scrolls, forward and back, and the words, the marks and the sky go with it', (t) => {
  const page = browser(t);
  for (const no of [1, 4, 8, 3, 12, 0]) {
    page.scroll(page.placeOf(STOPS[no]));
    page.pass(3);
    assert.ok(near(page.now().at, STOPS[no]), `part ${no}: ${page.now().at}`);
    assert.deepEqual([marked(page.cards, 'on'), marked(page.stops, 'aria-current'), page.root.dataset.part], [[no], [no], String(no)]);
    assert.deepEqual(marked(page.stops, 'past'), STOPS.map((_, i) => i).slice(0, no + 1));
    assert.equal(page.root.marks.has('by-day'), light(STOPS[no]).dark);
    assert.equal(page.stage.marks.get('--sky'), `rgb(${light(STOPS[no]).behind.map(Math.round).join(' ')})`);
  }
});

test('it follows the thumb softly, but does not play all that lies between when somebody jumps', (t) => {
  const page = browser(t);
  page.pass(0.1);
  page.scroll(page.placeOf(1));
  page.pass(0.1);
  assert.ok(page.now().at > 0.2 && page.now().at < 0.8, `${page.now().at}`);
  page.pass(3);
  const from = page.drawn.length;
  page.scroll(page.placeOf(9));
  page.pass(3);
  assert.ok(page.drawn.slice(from).every(({ at }) => at > 8.9), 'nothing between the two places is drawn');
});

test('between the words of two parts there are no words, and the mark stays at the first of them', (t) => {
  const page = browser(t);
  for (const at of [2.4, 2.8]) { page.scroll(page.placeOf(at)); page.pass(3); }
  assert.deepEqual([marked(page.cards, 'on'), marked(page.stops, 'aria-current'), page.root.dataset.part], [[], [2], '-1']);
});

test('it rests a while after the last scroll, wakes with the next one, and is not drawn out of the window', (t) => {
  const page = browser(t);
  page.scroll(page.placeOf(5));
  assert.ok(page.pass(30) > 1400, 'the clouds and the puppets go on for a while');
  page.pass(15);
  assert.equal(page.pass(2), 0, 'it rests');
  const { clock } = page.now();
  page.scroll(page.placeOf(5.1));
  assert.ok(page.pass(1) > 40 && page.now().clock > clock, 'it wakes');
  page.watchers.window([{ isIntersecting: false }]);
  page.pass(0.1);
  page.scroll(page.placeOf(5.2));
  assert.equal(page.pass(2), 0);
});

for (const [label, change] of [
  ['its letters arrive late', () => document.fonts.dispatchEvent(new Event('loadingdone'))],
  ['the browser gives its 3D picture back', ({ canvas }) => canvas.dispatchEvent(new Event('webglcontextrestored'))],
  ['the window gets another size', ({ watchers }) => watchers.size()],
  ['the page comes back from the background', () => document.dispatchEvent(new Event('visibilitychange'))],
])
  test(`a film at rest is drawn again when ${label}`, (t) => {
    const page = browser(t);
    page.pass(45);
    assert.equal(page.pass(1), 0);
    change(page);
    assert.ok(page.pass(1) > 0);
  });

test('who asks for less motion sees one still picture for each part, and it fades to the next one', (t) => {
  const page = browser(t, { calm: true });
  page.pass(0.1);
  for (const at of [0.2, 1.1, 2.8, 5.6, 9, 15.2]) { page.scroll(page.placeOf(at)); page.pass(0.5); }
  const seen = [...new Set(page.drawn.map(({ at }) => at))];
  assert.deepEqual(seen, [0, 1, 2, 5, 7, 12].map((no) => STOPS[no]));
  assert.equal(page.canvas.fades, seen.length - 1);
  assert.deepEqual([...new Set(page.drawn.map(({ clock }) => clock))], [0], 'nothing moves by itself');
  assert.equal(page.pass(1), 0);
});

test('the pause button stops what moves by itself, and the story still goes with the page', (t) => {
  const page = browser(t);
  page.pass(1);
  page.pause.dispatchEvent(new Event('click'));
  assert.equal(page.pause.marks.get('aria-pressed'), 'true');
  page.pass(1);
  const { clock } = page.now();
  assert.equal(page.pass(1), 0, 'nothing is drawn while nothing happens');
  page.scroll(page.placeOf(3));
  page.pass(3);
  assert.ok(near(page.now().at, 3) && page.now().clock === clock);
  page.pause.dispatchEvent(new Event('click'));
  page.pass(1);
  assert.ok(page.pause.marks.get('aria-pressed') === 'false' && page.now().clock > clock);
});

test('whoever chooses a part gets there, from everywhere on the page', (t) => {
  const page = browser(t);
  for (const [from, no] of [[0, 6], [9.5, 2], [2, 12]]) {
    page.scroll(page.placeOf(from));
    page.pass(3);
    const click = new Event('click', { cancelable: true });
    page.stops[no].dispatchEvent(click);
    assert.ok(click.defaultPrevented);
    page.pass(3);
    assert.ok(near(page.now().at, STOPS[no]), `part ${no}: ${page.now().at}`);
  }
});

test('the pause button is in the window from the first moment: as long as the film lies lower than it will stand, its rail is that much higher', (t) => {
  const page = browser(t);
  page.scroll(-48); // the film is still below something else
  page.pass(0.5);
  assert.deepEqual([page.stage.marks.get('--low'), page.now().at < 0.01], ['48px', true]);
  page.scroll(300);
  page.pass(0.5);
  assert.equal(page.stage.marks.get('--low'), '0px');
});

test('the picture gets the room that the words leave: below them, or beside them in a wide window', (t) => {
  const last = (page) => { const [wide, high, , rooms] = page.sizes.at(-1); return { wide, high, rooms }; };
  const below = last(browser(t));
  assert.deepEqual([below.wide, below.high, below.rooms.length], [390, HIGH, 3]);
  const end = WORDS.top + WORDS.high;
  for (const room of below.rooms) assert.deepEqual(room, { x: 6, y: end + 6, wide: 378, tall: RAIL - end - 12 });
  const beside = last(browser(t, { beside: true }));
  const side = WORDS.left + WORDS.wide;
  for (const room of beside.rooms) assert.deepEqual(room, { x: side + 12, y: 14, wide: 1440 - side - 36, tall: RAIL + 48 - 14 });
});

test('the mouse moves the eye a little, and one moment stays for a closer look', (t) => {
  const page = browser(t);
  page.root.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 390, clientY: 0 }));
  page.pass(3);
  assert.ok(near(page.now().right, 1) && near(page.now().down, -1));
  page.root.dispatchEvent(new CustomEvent('film:to', { detail: 9 }));
  page.scroll(page.placeOf(2));
  page.pass(2);
  assert.equal(page.now().at, 9);
});
