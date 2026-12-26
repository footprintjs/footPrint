/** The logos of the features: each feature has one, no two are the same, and all are in the strip that the pages load. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FEATURES } from '../src/by-feature/list.ts';
import { GET } from '../src/pages/flow-signs.svg.ts';
import { file, logo, signOf, SIGNS } from '../src/signs/icons.ts';

test('each feature has a logo of its own, and each logo has a feature', () => {
  assert.deepEqual(FEATURES.map(signOf).sort(), [...SIGNS].sort());
  assert.throws(() => signOf({ slug: 'something-new' }), /has no logo/);
});

test('the strip has the logos side by side, and no drawing is there twice', async () => {
  const svg = await GET().text();
  assert.equal(svg, file());
  const drawn = [...svg.matchAll(/<g id="([^"]+)" transform="translate\((\d+)\)">(.*?)<\/g>(?=<g id|<\/svg>)/g)];
  assert.deepEqual(drawn.map(([, id, to]) => [id, Number(to)]), SIGNS.map((id, n) => [id, n * 48]));
  assert.ok(svg.includes(`width="${SIGNS.length * 48}" height="48" viewBox="0 0 ${SIGNS.length * 48} 48"`), 'without its own size, Safari would squeeze it');
  assert.equal(new Set(drawn.map(([, , , what]) => what)).size, SIGNS.length);
  assert.ok(svg.length < 9000, 'every page of the docs loads it');
  // a class without a look would be drawn black
  for (const [, names] of svg.matchAll(/class="([^"]+)"/g)) for (const name of names.split(' ')) assert.ok(svg.includes(`.${name}{`) || svg.includes(`.${name}.`) || svg.includes(`,.${name}`), name);
});

test('a logo is a place along the strip, and the theme shows that piece of it', () => {
  // a background at p% lies p% of (its box - the strip) to the side, so logo n must lie n boxes to the left
  FEATURES.forEach((one) => {
    const [, share] = logo(one).match(/^--logo:([\d.]+)%$/);
    assert.ok(Math.abs((share / 100) * (SIGNS.length - 1) - SIGNS.indexOf(signOf(one))) < 0.001, one.slug);
  });
  const theme = readFileSync(new URL('../public/theme.css', import.meta.url), 'utf8');
  assert.match(theme, /\.logo, [^{]*\{[^}]*background: url\(flow-signs\.svg\) var\(--logo\) 0 \/ auto 100% no-repeat/);
});
