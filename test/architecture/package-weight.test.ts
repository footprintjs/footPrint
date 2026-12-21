/**
 * The published JavaScript carries no source map.
 *
 * WHY: every file of `dist/` once held its own map and its whole TypeScript source inside a comment. That was
 * 11.5 MB of an 18.7 MB package, and an agent that searches `node_modules` found it as noise. A map in a comment
 * is invisible to the door sizes, which a bundler measures without comments, so it is asked for here.
 *
 * Runs only from `npm run test:examples` (vitest.built-package-tests.ts), which builds first.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, it } from 'vitest';

it('no built file carries or names a source map', () => {
  const files = readdirSync('dist', { recursive: true, encoding: 'utf8' });
  const scripts = files.filter((file) => file.endsWith('.js'));

  expect(scripts.length).toBeGreaterThan(100);
  expect(files.filter((file) => file.endsWith('.map'))).toEqual([]);
  expect(scripts.filter((file) => readFileSync(join('dist', file), 'utf8').includes('sourceMappingURL='))).toEqual([]);
});
