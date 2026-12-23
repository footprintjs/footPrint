/** The film of How it works moves when the reader scrolls, and rests after that. A browser made of a few plain objects plays it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { play } from '../src/how-it-works/scroll.ts';

function browser(t) {
  const [frames, watchers, watched] = [[], {}, {}];
  let [now, top] = [1000, 0];
  const watching = (name) => class {
    constructor(say) { watchers[name] = say; }
    observe(...what) { watched[name] = what; }
  };
  const canvas = Object.assign(new EventTarget(), { clientWidth: 1440, clientHeight: 836 });
  const page = new EventTarget();
  const fonts = new EventTarget();
  const globals = {
    document: { fonts, documentElement: {} },
    addEventListener: page.addEventListener.bind(page),
    getComputedStyle: () => ({ top: '64px' }),
    devicePixelRatio: 1,
    requestAnimationFrame: (draw) => frames.push(draw),
    ResizeObserver: watching('size'),
    IntersectionObserver: watching('window'),
    MutationObserver: watching('theme'),
  };
  for (const [name, value] of Object.entries(globals)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    t.after(() => (before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name]));
  }
  const root = {
    classList: { contains: () => true },
    offsetHeight: 836 + 10_000,
    style: { setProperty() {} },
    querySelector: (what) => (what === 'canvas' ? canvas : { offsetHeight: 836 }),
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ top: 64 - top }),
  };
  const drawn = [];
  play(root, 12, () => ({ resize() {}, draw: (at, clock) => drawn.push({ at, clock }) }));
  return {
    drawn, watchers, watched, canvas, fonts,
    scroll: (to) => { top = to; page.dispatchEvent(new Event('scroll')); },
    /** So many seconds of the page, 50 frames each. It gives how often the film was drawn in them. */
    pass: (seconds) => {
      const before = drawn.length;
      for (let i = 0; i < seconds * 50; i += 1) { now += 20; for (const one of frames.splice(0)) one(now); }
      return drawn.length - before;
    },
  };
}

test('the film goes where the reader scrolls, and is not drawn any more a while after that', (t) => {
  const page = browser(t);
  page.scroll(5000);
  assert.ok(page.pass(4) > 100);
  assert.equal(page.drawn.at(-1).at, 6);
  page.pass(8);
  assert.equal(page.pass(3), 0, 'it rests');
  const { clock } = page.drawn.at(-1);
  page.scroll(5010);
  assert.ok(page.pass(1) > 40, 'it wakes');
  assert.ok(page.drawn.at(-1).clock > clock);
});

for (const [label, change] of [
  ['the reader changes the theme', ({ watchers }) => watchers.theme()],
  ['its letters arrive late', ({ fonts }) => fonts.dispatchEvent(new Event('loadingdone'))],
  ['the browser gives its 3D picture back', ({ canvas }) => canvas.dispatchEvent(new Event('webglcontextrestored'))],
  ['the window gets another size', ({ watchers }) => watchers.size()],
  ['it comes back into the window', ({ watchers }) => { watchers.window([{ isIntersecting: false }]); watchers.window([{ isIntersecting: true }]); }],
])
  test(`a film at rest is drawn again when ${label}`, (t) => {
    const page = browser(t);
    page.pass(10);
    assert.equal(page.pass(1), 0);
    const before = page.drawn.length;
    change(page);
    page.pass(1);
    assert.ok(page.drawn.length > before);
  });

test('the film watches the theme where the site sets it', (t) => {
  const [where, { attributes, attributeFilter }] = browser(t).watched.theme;
  assert.equal(where, document.documentElement);
  assert.deepEqual([attributes, attributeFilter], [true, ['data-theme']]);
});

test('a film out of the window is not drawn', (t) => {
  const page = browser(t);
  page.watchers.window([{ isIntersecting: false }]);
  page.pass(0.1);
  page.scroll(300);
  assert.equal(page.pass(2), 0);
});
