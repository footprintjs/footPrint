/** What moves in the small round signs of the four recorders: lines that go up, three ticks, a needle and a bell. And the numbers that roll on. */
import type { Moving } from '../motion/frames.ts';
import { Track } from '../motion/track.ts';

type Add = (track: Track) => Moving;
const follow = (moves: Moving) => `data-m="${moves['data-m']}" style="${moves.style}"`;

/** The lines go up by one whenever something was written. */
export function roll(add: Add, when: readonly number[]): string {
  const goes = new Track({ y: 0 });
  when.forEach((t, i) => goes.to(t, 0.2, { y: -5.5 * (i + 1) }, 'out'));
  const lines = Array.from({ length: when.length + 9 }, (_, i) => `<path class="${i % 3 ? 'line' : 'line head'}" d="M-10 ${6 + i * 5.5}H${[10, 5, 8, 2][i % 4]}"/>`);
  return `<g clip-path="circle(25px at 0 0)"><g ${follow(add(goes))}>${lines.join('')}</g></g>`;
}
export function ticks(add: Add, when: readonly number[]): string {
  const places = [[-9, -8], [10, -2], [-4, 11]] as const;
  return when.map((t, i) => {
    const pops = new Track({ o: 0, s: 0.6 }).to(t, 0.25, { o: 1, s: 1 }, 'back');
    return `<g transform="translate(${places[i]!.join(' ')})"><circle class="empty" r="8"/><g ${follow(add(pops))}><circle class="yes" r="8.5"/><path class="tick" d="M-4 .5L-1 3.700L4.500 -3.500"/></g></g>`;
  }).join('');
}
export function needle(add: Add, when: readonly number[]): string {
  const turns = new Track({ r: -120 });
  when.forEach((t, i) => turns.to(t, 0.25, { r: -120 + (200 / when.length) * (i + 1) }, 'back'));
  const marks = Array.from({ length: 17 }, (_, i) => `<path class="${i > 12 ? 'mark high' : 'mark'}" transform="rotate(${-120 + i * 15})" d="M0 -23V${i % 2 ? -20.5 : -17.5}"/>`);
  return `${marks.join('')}<g ${follow(add(turns))}><path class="needle" d="M-1.800 5L-.6 -20H.6L1.800 5Z"/></g><circle class="hub" r="3.600"/>`;
}
/** It rings when it is called, and one can see to the end that it did. */
export function bell(add: Add, rings: number): string {
  const [swings, waves] = [new Track(), new Track({ o: 0 }).to(rings, 0.1, { o: 1 })];
  [22, -20, 17, -13, 9, -5, 0].forEach((r, i) => swings.to(rings + i * 0.09, 0.09, { r }));
  return `<g ${follow(add(waves))}><circle class="red" r="34"/></g><g ${follow(add(swings))}><path class="bell" d="M-13 9C-9 5 -9.500 0 -8.500 -6C-7.500 -12 -4 -14.500 0 -14.500S7.500 -12 8.500 -6C9.500 0 9 5 13 9Z"/><path class="bell" d="M-4 9A4 4 0 0 0 4 9Z"/></g>`;
}

/** So much room has a digit. */
const [WIDE, HIGH] = [20, 30];
export const DIGIT = `0 0 ${WIDE} ${HIGH}`;
/** The number rolls on to each new value at its moment. */
export function counter(add: Add, values: readonly (readonly [at: number, value: number])[]): string {
  const last = values.at(-1)![1];
  if (last > 9) throw new Error(`One digit has no place for ${last}.`);
  const rolls = new Track({ y: 0 });
  for (const [t, value] of values) if (value) rolls.to(t, 0.32, { y: -HIGH * value }, 'soft');
  return `<g ${follow(add(rolls))}>${Array.from({ length: last + 1 }, (_, i) => `<text x="${WIDE / 2}" y="${HIGH * i + 24}">${i}</text>`).join('')}</g>`;
}
