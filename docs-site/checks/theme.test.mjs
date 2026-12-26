/** The look of every page: its colours can be read by night and by day, and its footprints follow the reader. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STEP, walked } from '../src/signs/walk.ts';
import { here, PAGES } from '../src/site.ts';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const css = read('public/theme.css').replace(/\/\*[\s\S]*?\*\//g, '');
const colours = (start) => {
  const from = css.indexOf(start);
  assert.ok(from >= 0, start);
  const open = css.indexOf('{', from);
  return { on: css.slice(from, open).trim(), all: Object.fromEntries([...css.slice(open + 1, css.indexOf('}', open)).matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value])) };
};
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
