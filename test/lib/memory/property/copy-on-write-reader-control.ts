import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/**
 * Supplemental control for the fixed programs where 9.28.0 and the current
 * reader have different rules. The old corpus is immutable. Test BOTH sides,
 * including every observed commit, rather than accepting Date-shaped diffs.
 *
 * Keys are digest([family, program]), values are [digest(old), digest(control)].
 * Control engine: 7862e15f with foottrace 4.6.3, applying the v5 mask rule
 * independently after each applySmartMerge in snapshot replay. No live state
 * or commit is changed. For each declared path mask the leaf, or the first
 * scalar / array ancestor, leaving absent properties absent.
 *
 * Of 474 programs, 473 changed from 4.2.0 to 4.6.3 with a Date. The other
 * (pause 26a31c83a05c4bc31e2561eb30a140c7) changed only with the mask.
 * The inputs are the original corpus and fixed fast-check seeds 20261001
 * (500 charts), 20261002 (500 borrowed), 20261003 (200 witness charts)
 * and 20261005 (500 pause + direct). All other inputs use the old comparison.
 */
const controls: Record<string, [string, string]> = JSON.parse(
  readFileSync(new URL('../scenario/reference/copy-on-write-reader.json', import.meta.url), 'utf8'),
);

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);

export function readerControl(
  family: 'corpus' | 'chart' | 'borrowed' | 'pause',
  program: unknown,
  old: unknown,
  built: unknown,
): boolean {
  const key = digest([family, program]);
  const expected = controls[key];
  if (!expected) return false;
  for (const [index, value] of [old, built].entries()) {
    const actual = digest(value);
    if (actual !== expected[index]) {
      throw new Error(
        `${family} ${key}: ${index === 0 ? '9.28.0' : 'reader'} control changed from ${expected[index]} to ${actual}`,
      );
    }
  }
  return true;
}
