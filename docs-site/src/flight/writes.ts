/**
 * Who writes it down, with real things: a pencil writes each event of the run on a sheet of paper. When the writing comes
 * later, the events wait beside it as slips. The times are those of the race, and the picture goes with its strip.
 */
import { drawing, safe, type Picture, type World } from '../motion/iso.ts';
import { Track } from '../motion/track.ts';
import type { Race } from '../recorders/race.ts';

const SIZE = [400, 178] as const;
/** The first line of the paper, how far it is to the next one, and how wide the paper is. */
const [FIRST, STEP, PAPER] = [47, 32, 226];
/** One letter at the size of the words. */
const [LETTER, WIDE] = [14.5, 8.75];
/** Where the slips wait, each one a little lower than the last. */
const WAIT = { x: 78, y: 68 } as const;
const [SLIP_WIDE, SLIP_HIGH] = [118, 25];
/** Nobody sees these colours: here everything has a picture of its own. */
const NONE: World = { near: '', far: '', top: '', left: '', right: '', edge: '' };

/** `when` is the moment of the picture for a moment of the run, in ms, and `pencil` the picture of the pencil. */
export function writes({ way, spans, events }: Pick<Race, 'way' | 'spans' | 'events'>, when: (ms: number) => number, seconds: number, pencil: string): Picture {
  const notes = spans.filter(({ what }) => what === 'note');
  if (notes.length !== events.length || notes.some(({ from }, i) => from < events[i]!.at)) throw new Error('Each event is written once, and not before it happened.');
  const waits = way !== 'inline';
  const left = waits ? 158 : (SIZE[0] - PAPER) / 2;
  const [from, rests] = [left + 18, [left + PAPER - 84, FIRST + STEP * 3 + 21]] as const;

  return drawing(NONE, SIZE, seconds, (follow) => {
    // the pencil writes a line in the time that the recorder takes for it, and lies beside the words in between
    const hand = new Track({ x: rests[0], y: rests[1] });
    const lines = notes.map((note, i) => {
      const [begins, ends, y, long] = [when(note.from), when(note.to), FIRST + STEP * i, events[i]!.what.length * WIDE];
      const lasts = notes[i - 1] && begins - when(notes[i - 1]!.to) < 0.2;
      hand.to(lasts ? begins : begins - 0.22, lasts ? 0.16 : 0.22, { x: from, y: y + 3 }, 'soft');
      const [start, parts] = [begins + (lasts ? 0.16 : 0), 8];
      const beat = (ends - 0.06 - start) / parts;
      const covers = new Track({ x: 0 });
      for (let k = 1; k <= parts; k++) {
        hand.to(start + beat * (k - 1), beat, { x: from + (long * k) / parts, y: y + (k === parts ? 3 : k % 2 ? -3 : 4) }, 'even');
      }
      covers.to(start, beat * parts, { x: long + 8 }, 'even');
      const next = notes[i + 1];
      if (!next || when(next.from) - ends > 0.5) hand.to(ends, 0.3, { x: rests[0], y: rests[1] });
      return `<text class="wrote-it" x="${from}" y="${y}" font-size="${LETTER}">${safe(events[i]!.what)}</text><g ${follow(covers.to(seconds - 0.3, 0.3, { x: 0 }))}><rect class="empty" x="${from - 3}" y="${y - 17}" width="${long + 7}" height="23"/></g>`;
    });
    const ruled = notes.map((_, i) => `M${left + 1} ${FIRST + 8 + STEP * i}H${left + PAPER - 1}`).join('');
    const sheet = `<rect class="page" x="${left}" y="14" width="${PAPER}" height="152"/><clipPath id="${way}-page"><rect x="${left}" y="14" width="${PAPER}" height="152"/></clipPath><g clip-path="url(#${way}-page)">${lines.join('')}</g><path class="ruled" d="${ruled}"/><path class="margin" d="M${left + 11} 14V166"/>`;

    // a slip comes from the plane, waits, and leaves when it is its turn
    const slips = waits ? notes.map((note, i) => {
      const [made, taken] = [when(events[i]!.at), Math.max(when(note.from), when(events[i]!.at) + 0.45)];
      const goes = new Track({ o: 0, x: WAIT.x, y: -34, r: 8 }).to(made, 0.1, { o: 1 }).to(made + 0.1, 0.32, { y: WAIT.y + (i % 2) * 15, r: i % 2 ? 2.5 : -2 }, 'out').to(taken, 0.3, { x: WAIT.x + 74, y: FIRST + STEP * i - 4, r: 0 }).to(taken + 0.24, 0.14, { o: 0 });
      return `<g ${follow(goes)}><rect class="slip" x="${-SLIP_WIDE / 2}" y="${-SLIP_HIGH / 2}" width="${SLIP_WIDE}" height="${SLIP_HIGH}"/><text class="slip-says" y="3.800" font-size="${Math.min(11, (SLIP_WIDE - 8) / (events[i]!.what.length * 0.605)).toFixed(1)}">${safe(events[i]!.what)}</text></g>`;
    }).join('') : '';
    return `${sheet}${slips}<g ${follow(hand.to(seconds - 0.3, 0.3, { x: rests[0], y: rests[1] }))}><image href="${pencil}" x="-9.500" y="-85" width="116" height="96.700"/></g>`;
  });
}
