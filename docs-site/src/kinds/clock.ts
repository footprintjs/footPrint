/**
 * A clock that only moves when the program works or waits. The library runs on it as it does in an app, so the order of
 * things is its own, and only the length of each piece of work is ours. Every build gets the same times and the same
 * order, on a busy computer too.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

export interface Clock {
  readonly now: number;
  /** Keeps the one thread busy. */
  work(ms: number): void;
  /** Waits for something else. The thread is free. */
  wait(ms: number): Promise<void>;
  /** Runs a program to its end. It takes this clock for the clock of its computer. */
  run(program: () => Promise<unknown>): Promise<void>;
}

/**
 * The queue of the library asks the computer for the time, to know when its 2 ms are over, and a retry asks how long a try
 * took. A program on a clock of ours gets the time of that clock. Everybody else gets the time of the computer, also
 * while such a program runs.
 */
const clocks = new AsyncLocalStorage<Clock>();
for (const of of [performance, Date]) {
  const computer = of.now.bind(of);
  of.now = () => clocks.getStore()?.now ?? computer();
}

/** Lets every promise go on that can go on. */
const settle = () => new Promise<void>((done) => setTimeout(done, 0));
/** How often to look again when nothing is due here: the library has real timers of its own, such as the wait before a retry. */
const PATIENCE = 10_000;

export function clock(): Clock {
  let now = 0;
  const due: { at: number; go: () => void }[] = [];
  const own: Clock = {
    get now() { return now; },
    work(ms) { now += ms; },
    wait: (ms) => new Promise((go) => void due.push({ at: now + ms, go })),
    async run(program) {
      let running = true;
      const end = clocks.run(own, program).finally(() => { running = false; });
      end.catch(() => {}); // it is awaited below
      let idle = 0;
      for (await settle(); running || due.length; await settle()) {
        due.sort((a, b) => a.at - b.at);
        const next = due.shift();
        if (next) {
          now = Math.max(now, next.at);
          next.go();
          idle = 0;
        } else if ((idle += 1) > PATIENCE) throw new Error('The clock stands still: the program waits for something that never comes.');
      }
      await end;
    },
  };
  return own;
}

/** The clock of all example flows. */
export const time = clock();
export const { wait } = time;
