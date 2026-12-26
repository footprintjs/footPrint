/** The look of every page: its colours can be read by night and by day, and its footprints follow the reader. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { head } from '../src/about.ts';
import { WORLDS } from '../src/shapes/worlds.ts';
import { STEP, walked } from '../src/signs/walk.ts';
import { current, here, PAGES } from '../src/site.ts';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const css = read('public/theme.css').replace(/\/\*[\s\S]*?\*\//g, '');
const colours = (start) => {
  const from = css.indexOf(start);
  assert.ok(from >= 0, start);
  const open = css.indexOf('{', from);
  return { on: css.slice(from, open).trim(), all: Object.fromEntries([...css.slice(open + 1, css.indexOf('}', open)).matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value])) };
};
test('every page loads the look, by an address that is new whenever the look is', () => {
  const looks = head.filter(({ attrs }) => attrs.rel === 'stylesheet').map(({ attrs }) => attrs.href);
  assert.deepEqual(looks, [`/footPrint/theme.css?${createHash('sha256').update(read('public/theme.css')).digest('hex').slice(0, 8)}`]);
});

const night = colours(':root, .flow-first');
const day = colours(":root[data-theme='light']");
const BY = { night: night.all, day: { ...night.all, ...day.all } };

test('a page with pictures is on yellow paper, whatever the theme of the reader is', () => {
  assert.equal(day.on, ":root[data-theme='light'], :root:has(.home, .feature), .flow-first.on-paper");
  // a film goes from the night to the day, so each colour of the day has to be there by night as well
  for (const name of Object.keys(day.all)) assert.ok(name in night.all || name === '--sl-color-purple-high', `the night needs ${name}`);
  assert.equal(css.match(/data-theme/g).length, 1, 'all colours of the day stand in one place');
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(day.all['--floor'].slice(at, at + 2), 16));
  assert.ok(r >= g && g - b > 20, 'the paper is yellow');
});

const value = (theme, name) => {
  const text = BY[theme][name];
  const next = text.match(/^var\((--[\w-]+)\)$/);
  return next ? value(theme, next[1]) : text;
};
const bright = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [bright(a), bright(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const WORDS = [
  ['--ink', ['--floor', '--top', '--board']], ['--soft', ['--floor', '--board', '--sl-color-bg-nav', '--sl-color-bg-sidebar']],
  ['--ink', ['--end', '--if']], ['--on-gold', ['--gold']], ['--on-main', ['--main']], ['--foot', ['--sl-color-bg-nav']], ['--paper-ink', ['--paper']], ['--name', ['--sl-color-bg-nav', '--board']],
  ['--sl-color-text', ['--floor', '--board', '--sl-color-black', '--sl-color-gray-6']], ['--sl-color-text-accent', ['--floor', '--board']], ['--sl-color-gray-3', ['--floor', '--board']],
];
for (const theme of ['night', 'day']) {
  test(`words can be read by ${theme}`, () => {
    for (const [word, grounds] of WORDS)
      for (const ground of grounds) {
        const much = contrast(value(theme, word), value(theme, ground));
        assert.ok(much >= 4.5, `${word} on ${ground} by ${theme}: ${much.toFixed(2)}`);
      }
  });
}

test('the ring of the keyboard can be seen on every ground, and no page makes its own', () => {
  const [, reached, light, ring] = css.match(/:where\(([^)]+)\):focus-visible, [^{]*\{ --lit: 0 0 0 3px (#fff); outline: 3px solid var\((--ring)\); outline-offset: 3px; \}/).map((one) => (one === '#fff' ? '#ffffff' : one));
  assert.equal(reached, 'a, button, summary, select, pre, video, [tabindex]');
  const dark = colours(':root {').all[ring];
  assert.ok(contrast(light, dark) >= 3, 'the two lines differ');
  // what lies behind something that can be pressed
  const grounds = (theme) => [
    ...['--floor', '--top', '--board', '--paper', '--plate', '--sl-color-bg-nav', '--sl-color-bg-sidebar', '--sl-color-black'].map((name) => [name, value(theme, name)]),
    ...Object.entries(WORLDS).flatMap(([kind, { near, far }]) => [[`${kind}, near`, near], [`${kind}, far`, far]]),
  ];
  for (const theme of ['night', 'day'])
    for (const [name, ground] of grounds(theme)) {
      const most = Math.max(contrast(light, ground), contrast(dark, ground));
      assert.ok(most >= 3, `the ring on ${name} by ${theme}: ${most.toFixed(2)}`);
    }
  // what has a shadow of its own keeps it, and gets the light line too: nothing but the rules of the ring may set `--lit`, and it stays where it is set
  assert.match(css, /@property --lit \{ syntax: '\*'; inherits: false; \}/);
  const shadows = [...css.matchAll(/([^{}]+)\{[^}]*?box-shadow: ([^;]+);/g)].filter(([, on]) => !/::(before|after)/.test(on)).map(([, , what]) => what);
  assert.ok(shadows.length >= 4);
  for (const what of shadows) assert.match(what, /^(var\(--lit(, 0 0 #0000)?\)|inset 0 0 0 6px #fff)/);
  assert.equal(css.match(/--lit:/g).length, 1);
  assert.match(read('src/how-it-works/how.css'), /\.live-log button\[data-on-the-way\] \{\n {2}box-shadow: var\(--lit, 0 0 #0000\), /);
  // code that scrolls has the ring inside: the blocks of the docs take its colour from the config
  assert.match(css, /\npre:focus-visible \{ box-shadow: inset 0 0 0 6px #fff; outline-offset: -3px; \}/);
  assert.match(read('astro.config.mjs'), /focusBorder: 'var\(--ring\)'/);
  const styles = readdirSync(new URL('../src', import.meta.url), { recursive: true }).filter((path) => /\.(css|astro)$/.test(path));
  assert.deepEqual(styles.filter((path) => /outline:(?!\s*none)/.test(read(`src/${path}`))), []);
});

test('a page with one look has no choice of a theme, and no line where the choice would begin', () => {
  assert.match(css, /:root:has\(\.home, \.feature\) starlight-theme-select, :root:has\(\.home, \.feature\) \.social-icons::after \{ display: none; \}/);
});

test('of the two lines below the switch, the one that is not seen is not read out', () => {
  assert.match(read('src/as-is/as-is.css'), /\[data-as-is='plan'\] \.in-app,\n\[data-as-is='app'\] \.in-plan \{\n {2}opacity: 0;\n {2}visibility: hidden;/);
});

test('what led to a value can be seen by its green', () => {
  for (const theme of ['night', 'day']) assert.ok(contrast(value(theme, '--green'), value(theme, '--board')) >= 3, theme);
});

test('the logo in the header is the sign of the tab', () => {
  assert.equal(read('src/assets/logo.svg'), read('public/favicon.svg'));
});

test('the footprint in the header stands under the page the reader is on', () => {
  const names = PAGES.map(([name]) => name);
  for (const [path, name] of [['/footPrint/', undefined], ['/footPrint', undefined], ['/footPrint/how-it-works/', 'How it works'], ['/footPrint/features/fork/', 'Features'], ['/footPrint/blog/2/', 'Blog'], ['/footPrint/api/footprintjs/', 'Docs'], ['/footPrint/guides/patterns/detach/', 'Docs']]) {
    assert.equal(here(path), name, path);
    if (name) assert.ok(names.includes(name));
  }
});

test('a link of the header is the page itself, or a part that the page belongs to', () => {
  const said = (path) => PAGES.map(([name, href]) => current(path, name, href)).filter(Boolean);
  for (const path of ['/footPrint/features/', '/footPrint/features', '/footPrint/blog/', '/footPrint/getting-started/quick-start/']) assert.deepEqual(said(path), ['page'], path);
  for (const path of ['/footPrint/features/fork/', '/footPrint/blog/2/', '/footPrint/api/footprintjs/']) assert.deepEqual(said(path), ['true'], path);
  for (const path of ['/footPrint/', '/footPrint/404/', '/footPrint/404.html', '/footPrint/404']) assert.deepEqual(said(path), [], path);
});

test('the footprints on a road go in whole steps, never back past its start and never past its end', () => {
  const [top, high] = [500, 6 * STEP];
  assert.equal(walked(400, top, high), 0);
  assert.equal(walked(top + STEP - 1, top, high), 0);
  assert.equal(walked(top + STEP, top, high), STEP);
  assert.equal(walked(top + 3.5 * STEP, top, high), 3 * STEP);
  assert.equal(walked(9999, top, high), high);
  // a foot in signs.css is as high as a step here
  assert.match(read('src/signs/signs.css'), new RegExp(`40px ${2 * STEP}px repeat-y`));
});
