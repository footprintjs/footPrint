/**
 * inTurn — run pieces of work at most `limit` at a time, started in the order they are given.
 *
 * A piece whose turn has not come is not called at all. The next one starts when one that runs has settled, however
 * it settled.
 */

/** Why `limit` cannot be one, or `undefined`. With 0, nothing would ever start. */
export function inTurnProblem(limit: unknown): string | undefined {
  if (Number.isInteger(limit) && (limit as number) >= 1) return undefined;
  return (
    `concurrency is how many branches run at once, a whole number from 1 (got ${String(limit)}). ` +
    'Leave it out to run all of them at once.'
  );
}

export function inTurn(limit: number): <T>(work: () => Promise<T>) => Promise<T> {
  let free = limit;
  const waiting: (() => void)[] = [];
  return async (work) => {
    if (free > 0) free -= 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await work();
    } finally {
      // Hand the place on, or give it back.
      const start = waiting.shift();
      if (start) start();
      else free += 1;
    }
  };
}
