import { describe, expect, it, vi } from 'vitest';

import { boundedIndexedWork } from '../../../../src/lib/sinks/indexedIO.js';

describe('indexed reader operation admission and timing', () => {
  it('releases a cancelled reservation once without submitting any work', async () => {
    const work = vi.fn(async () => ['row']);
    const settled = vi.fn();
    await expect(boundedIndexedWork(work, 1_000, AbortSignal.abort(), settled)).resolves.toEqual({
      status: 'unknown',
      reason: 'cancelled',
    });
    expect(work).not.toHaveBeenCalled();
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it.each(['value', 'error'] as const)(
    'returns timeout for a late %s before the timer callback can run',
    async (kind) => {
      const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
      const settled = vi.fn();
      const original = Error('adapter diagnostic');
      try {
        const result = await boundedIndexedWork(
          async (signal) => {
            expect(signal.aborted).toBe(false);
            clock.mockReturnValue(1_000);
            if (kind === 'error') throw original;
            return ['row'];
          },
          1_000,
          undefined,
          settled,
        );
        expect(result).toEqual({ status: 'unknown', reason: 'timeout' });
        expect(settled).toHaveBeenCalledTimes(1);
      } finally {
        clock.mockRestore();
      }
    },
  );

  it('returns a timely successful row and releases its reservation once', async () => {
    const settled = vi.fn();
    await expect(boundedIndexedWork(async () => ['row'], 1_000, undefined, settled)).resolves.toEqual(['row']);
    expect(settled).toHaveBeenCalledTimes(1);
  });
});
