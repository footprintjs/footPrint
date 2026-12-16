/** Built public consumer; the same fixture also qualifies the actual packed archive. */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

describe('optional testing built package', () => {
  it.each(['cjs', 'esm'])('drives native scenarios and preserves refusals through %s', (format) => {
    const result = spawnSync(process.execPath, [resolve('test/fixtures/testing-package.cjs'), format], {
      encoding: 'utf8',
      timeout: 30_000,
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      format,
      crossPauses: 1,
      delivered: 2,
      saved: 2,
      missing: 'stored-root-missing',
      zeroBudgetResumes: 0,
      getters: 0,
      originalError: true,
    });
  });
});

describe('one live and reopened loop rule', () => {
  it.each(['cjs', 'esm'])('answers every captured occurrence through %s', (format) => {
    const result = spawnSync(process.execPath, [resolve('test/fixtures/loop-control.cjs'), format], {
      encoding: 'utf8',
      timeout: 30_000,
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      format,
      cases: ['full', 'delta'].flatMap((commitValues) => [
        { commitValues, passes: 0, visits: 5, reentries: [], exit: 'more#2', after: null },
        { commitValues, passes: 1, visits: 8, reentries: ['more#2'], exit: 'more#5', after: null },
        {
          commitValues,
          passes: 3,
          visits: 14,
          reentries: ['more#2', 'more#5', 'more#8'],
          exit: 'more#11',
          after: null,
        },
      ]),
    });
  });
});
