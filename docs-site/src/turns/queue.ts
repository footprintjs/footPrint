/**
 * Who stands where in the line, and when. The line is a plain one: first come, first served. The real order of the turns
 * has to follow from it, or there is no page. Pure numbers, in seconds; ./field.ts draws them.
 */
import type { Turn, Who } from './run.ts';

/** To go up by one place, to leave (and as long again to come back at the end of the line), and to say that nothing has to be done yet. */
export const [STEP, AWAY, BLINK] = [0.45, 0.42, 0.42];

/** A stay on the runway. The flow is sometimes there without a turn of its own: it only gets the next step ready. */
export interface Visit { readonly who: Who; readonly turn?: Turn; readonly at: number; readonly to: number }
/** Place 0 is the runway, and the line begins at 1. Who `comes` was not there before: they join at the end of the line. */
export interface Move { readonly who: Who; readonly at: number; readonly to: number | 'away'; readonly comes?: boolean }
export interface Day {
  readonly visits: readonly Visit[];
  readonly moves: readonly Move[];
  /** The line is empty from here on. */
  readonly opens: number;
  /** How long all of it is. */
  readonly seconds: number;
}

const long = ({ who, step, events }: Turn) => (step ? 0.9 + events * 0.12 : { flow: 1, notes: 1.15, other: 0.65, timer: 1.4 }[who]);

export function queue(turns: readonly Turn[], result: number): Day {
  const holds = (is: boolean, what: string) => { if (!is) throw new Error(`One line for all: ${what}.`); };
  const [visits, moves]: [Visit[], Move[]] = [[], []];
  const inLine: Who[] = ['flow', 'other'];
  let t = 0.9;
  const visit = (who: Who, stays: number, turn?: Turn) => { visits.push({ who, at: t, to: t + stays, ...(turn && { turn }) }); t += stays; };
  /** The first one leaves, for good or to stand at the end of the line again, and the others go up. */
  const next = (again: boolean) => {
    const who = inLine.shift()!;
    moves.push({ who, at: t, to: 'away' }, ...inLine.map((one, place) => ({ who: one, at: t, to: place })));
    if (again) moves.push({ who, at: t + AWAY, to: inLine.push(who) - 1, comes: true });
    t += STEP;
  };

  const left = { other: turns.filter(({ who }) => who === 'other').length };
  for (const turn of turns.filter(({ who }) => who !== 'timer')) {
    while (inLine[0] !== turn.who) {
      holds(inLine[0] === 'flow', `it is not the turn of ${turn.who}`);
      visit('flow', BLINK);
      next(true);
    }
    // the first event puts the notes in the line
    if (turn === turns[0]) moves.push({ who: 'notes', at: t + 0.04, to: inLine.push('notes') - 1, comes: true });
    visit(turn.who, long(turn), turn);
    if (turn.who === 'other') left.other -= 1;
    next(turn.who === 'flow' || (turn.who === 'notes' ? turn.left : left.other) > 0);
  }
  holds(inLine.join() === 'flow', 'somebody is left in it');
  visit('flow', 1.5);
  next(false);
  // nobody stands in the line any more, so the timer may go
  const [opens, ring] = [t, turns.at(-1)!];
  t += 1.1;
  holds(ring.who === 'timer' && ring.from === result, 'the timer does not come last');
  visit('timer', long(ring), ring);
  return { visits, moves, opens, seconds: t + 1.6 };
}
