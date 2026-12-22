/**
 * inTurn — run pieces of work at most `limit` at a time, started in the order they are given.
 *
 * A piece whose turn has not come is not called at all. The next one starts when one that runs has settled, however
 * it settled.
 */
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
