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
      zeroBudgetResumes: 0,
      getters: 0,
      originalError: true,
    });
  });
});
