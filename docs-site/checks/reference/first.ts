/**
 * A library that has every shape once. The pages made from it are in `expected.md`.
 *
 * @module
 */

/** The rules of a try. */
export interface Policy {
  /** At least 1. */
  readonly times: number;
  /**
   * How long to wait, in ms.
   *
   * @default 100
   * @see {@link Policy.times}
   */
  wait?: number;
  /** Asked before each try. */
  before?(attempt: number): boolean;
  /** A quoted name. */
  'max-wait'?: number;
  report: {
    /** Told of each error. */
    onError?: (error: Error) => void;
  };
}

/** A thing that can be closed. */
export interface Closable {
  close(): void;
}

/** What JSON can say about a value. */
export interface Schema {
  type?: string;
  /** Whatever else the standard has. */
  [key: string]: unknown;
}

/** Runs things. */
export abstract class Base {
  /** Runs one. */
  run(): string {
    return '';
  }
  /** Each one stops in its own way. */
  abstract stop(): void;
}

/**
 * Runs things by a {@link Policy}.
 *
 * @remarks It keeps nothing between two runs.
 * @typeParam T What a run gives.
 * @example
 * ```ts
 * new Runner({ times: 2, report: {} }).run();
 * ```
 */
export class Runner<T extends string = string> extends Base implements Closable {
  /** How many there are. */
  static count = 0;
  /** Makes one for a test. */
  static forTest(policy?: Policy): Runner {
    return new Runner(policy ?? { times: 1, report: {} });
  }
  /** Where it is now. */
  state: 'idle' | 'running' = 'idle';
  note?: string;
  readonly policy: Policy;
  #speed = 1;
  /** @param policy The rules. */
  constructor(policy: Policy, first?: T) {
    super();
    this.policy = policy;
    this.note = first;
  }
  /** How many are left. */
  get left(): number {
    return 0;
  }
  /** From 1 to 10. */
  set speed(value: number) {
    this.#speed = value;
  }
  /**
   * @deprecated Use {@link Base.run}.
   * @throws When it is closed.
   * @returns How fast it is.
   */
  start(): number {
    return this.#speed;
  }
  stop(): void {}
  close(): void {}
}

/** One text. */
export function read(path: string): string;
/** All texts. */
export function read(paths: readonly string[], limit?: number): string[];
export function read(from: string | readonly string[]): string | string[] {
  return typeof from === 'string' ? from : [...from];
}

/**
 * Tries it until it works.
 *
 * @param job What to try.
 * @param options How to try.
 * @returns What the job gave.
 */
export function attempt<const T>(
  job: (signal: AbortSignal) => Promise<T>,
  options: {
    /** How often. */
    times?: number;
    /** Between two tries. */
    readonly wait: number;
  } = { wait: 0 },
  ...rest: string[]
): Promise<T> {
  return job(new AbortController().signal);
}

export function isPolicy(value: unknown): value is Policy {
  return !!value;
}
/** Stops when it is not one. */
export function mustBe(value: unknown): asserts value is Policy {}
export function make(policy: Policy): Runner {
  return new Runner(policy);
}

/** What can be made with `new`. */
export type Maker<in out T extends object> = { new (policy: Policy): T; readonly label: string };
export type Handler = (error: Error, again: () => void) => void | Promise<void>;
export type Parts<T> = T extends (infer One extends string)[] ? One : T extends { a: infer A } ? A | null : never;
export type Whole<T> = { -readonly [K in keyof T as `get-${string & K}`]-?: () => T[K] };
export type Pair = readonly [first: string, second?: number, ...rest: bigint[]];
export type Mixed = (string | -1n | "it's")[] | typeof words | Policy['report'] | Promise<Record<string, { a: 1 }>>;
export type Loose = [(string | undefined) extends unknown ? 1 : 2, (() => void)[], keyof (Policy | Schema)];
export type Counts = { [name: string]: number; total: number }[];
/** Two ways to call it. */
export type Both = { (one: string): string; (one: number, two: number): number };

/** The words. */
export const words = {
  /** Said first. */
  hello: 'hello',
  /** Adds two. */
  add: (a: number, b: number): number => a + b,
} as const;
export const LIMIT = 10;

/** How it went. */
export enum Outcome {
  /** It worked. */
  Ok = 'ok',
  Failed = 'failed',
}

/** Not a type of the JavaScript of TypeDoc: `Map<string>` &amp; more. It has <b>no</b> style.
 *
 * # A title of its own
 *
 * @beta
 * @since 2.0
 */
export type Odd = string;

/** Another thing than {@link Runner}. */
export function runner(): Runner {
  return Runner.forTest();
}
/** The code has another name for it inside. */
type Inside = { a: Policy };
export { type Inside as Outside };
export const takes = (one: Inside, times = 3): void => {};
class Hidden {
  /** From a class that no door hands out. */
  kept = true;
}
export class Shown extends Hidden {}
