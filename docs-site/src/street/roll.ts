/** All calls of the order on one line: the column of each call, the part of the street it belongs to, and when the line is played. */
import { Track } from '../motion/track.ts';
import type { ShapeId } from '../shapes/shapes.ts';
import type { Call } from './calls.ts';

/** Which part of the street each step of the order belongs to. */
const PARTS: Readonly<Record<string, ShapeId>> = {
  order: 'steps', stock: 'together', card: 'together', address: 'together', extras: 'several', wrap: 'several', insure: 'several', guard: 'several',
  each: 'each', write: 'loop', check: 'loop', again: 'loop', good: 'loop', ask: 'ask', pay: 'inside', 'pay/charge': 'again', shipping: 'fork', express: 'fork', standard: 'fork', mail: 'aside', thank: 'stream',
};
/** The columns of the night in which the flow waits for a person. */
const NIGHT = 13;
/** Seconds before the first call. */
const BEGIN = 0.7;

export interface Roll {
  readonly columns: number;
  /** Where the night is, in columns. */
  readonly night: readonly [from: number, to: number];
  column(i: number): number;
  /** The run itself belongs to no part. */
  part(i: number): ShapeId | undefined;
  /** The moment of a call, and the moment after the last one. */
  at(i: number): number;
  readonly end: number;
  /** What goes along with the calls from its look before the first one to its look after the last one, and back again at the end. */
  over(look: 'open' | 'pan', to: number, rest: number, back: number): Track;
}

/** Plays the calls, `beat` seconds for each column. */
export function roll(calls: readonly Call[], beat: number): Roll {
  const sleeps = calls.findLastIndex(({ hook }) => hook === 'onPause');
  const splits = calls.findIndex(({ hook }) => hook === 'onFork');
  if (sleeps < 0 || splits < 0) throw new Error('The order has no pause or no fork any more.');
  const column = (i: number) => i + (i > sleeps ? NIGHT : 0);
  const columns = calls.length + NIGHT;
  const end = BEGIN + columns * beat;
  return {
    columns,
    night: [column(sleeps) + 1, column(sleeps + 1)],
    column,
    part(i) {
      const step = calls[i]!.id.split('#')[0]!;
      if (step === '__root__') return undefined;
      // the first step ends where its ways begin
      const found = step === 'order' && i >= splits ? 'together' : PARTS[step.split('~')[0]!];
      if (!found) throw new Error(`No part of the street has the step "${step}".`);
      return found;
    },
    at: (i) => BEGIN + (column(i) + 0.5) * beat,
    end,
    over: (look, to, rest, back) => new Track({ [look]: 0 }).to(BEGIN, end - BEGIN, { [look]: to }, 'even').to(end + rest, back, { [look]: 0 }),
  };
}
