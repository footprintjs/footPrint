/**
 * The turns as a picture: JavaScript is an airfield with one runway. All that is ready stands in one line in front of it,
 * and a timer waits at the side until the line is empty. The things in it are pictures (../real/bake/field.py).
 */
import { drawing, flat, safe, seen, type At, type Moves, type World } from '../motion/iso.ts';
import { Track } from '../motion/track.ts';
import { sure } from '../kinds/tape.ts';
import { FRAMES, type Thing } from './frames.ts';
import { AWAY, queue, STEP, type Visit } from './queue.ts';
import { takeTurns, type Who } from './run.ts';

const EMBER: World = { near: '#a2431c', far: '#3d1109', top: '#cf6430', left: '#6b260f', right: '#96401b', edge: '#ffc7a1' };
/** The place on the runway, the places in the line, and where the timer waits. */
const PLACES: readonly At[] = [[0, -95], [0, 86], [0, 206]];
const [GONE, BEHIND, PAD]: readonly At[] = [[0, -335], [0, 350], [112, -95]];
/** On the wagon of the notes: where the pile of events lies, and the slot of the recorder. */
const [PILE, SLOT]: readonly At[] = [[0, 20, 20], [0, -15, 44]];
/** Its name is painted on the runway, where others have a number. */
const NAME = flat([0, -26], '<text class="runway-name">JavaScript</text>');
/** So much higher lies each slip. */
const PAPER = 3.1;

const n = (value: number) => String(Math.round(value * 100) / 100);
const to = (at: At, inner: string) => `<g transform="translate(${seen(at).map(n).join(' ')})">${inner}</g>`;
/** A picture stands on the ground at 0. */
const thing = (what: Thing, href: string) => { const [x, y, width, height] = FRAMES[what]; return `<image href="${href}" x="${x}" y="${y}" width="${width}" height="${height}"/>`; };
/** An event on its way: a small sheet that lies flat. */
const slip = flat([0, 0], '<rect class="slip" x="-14" y="-12" width="28" height="24" rx="1.5"/><path class="slip-text" d="M-8 -5H8M-8 0H8M-8 5H2"/>');
const wide = (text: string, letter: number) => text.length * letter * 0.605 + 16;
const label = (text: string, [x, y]: readonly [number, number]) => { const w = text.length * 7.1 + 15; return `<g class="who" transform="translate(${x} ${y})"><rect x="${n(-w / 2)}" y="-10.5" width="${n(w)}" height="21" rx="4"/><text y="4.6">${text}</text></g>`; };

/** The address of each picture. */
export type Pictures = Readonly<Record<'plane' | 'blue' | 'shade' | 'cart' | 'clock', string>>;

export async function line(pictures: Pictures = { plane: '', blue: '', shade: '', cart: '', clock: '' }) {
  const { turns, result, stats } = await takeTurns();
  const { visits, moves, opens, seconds } = queue(turns, result);

  // everybody's way: up in the line, away over the runway, and in at the end of the line
  const starts: Record<Who, At> = { flow: PLACES[0]!, other: PLACES[1]!, notes: BEHIND!, timer: PAD! };
  const ways = Object.fromEntries(Object.entries(starts).map(([who, at]) => { const [x, y] = seen(at); return [who, new Track({ o: 0, x, y }).to(0.05, 0.35, { o: 1 })]; })) as Record<Who, Track>;
  /** A plane goes up when it leaves, and its shadow stays on the ground. */
  const lifts: Partial<Record<Who, Track>> = { flow: new Track(), other: new Track() };
  const place = (at: At) => { const [x, y] = seen(at); return { x, y }; };
  for (const { who, at, to: where, comes } of [...moves].sort((a, b) => a.at - b.at)) {
    if (comes) ways[who].to(at, 0.001, place(BEHIND!));
    if (where === 'away') {
      ways[who].to(at, AWAY, place(GONE!), 'in');
      lifts[who]?.to(at + 0.05, AWAY - 0.05, { y: -74 }, 'in').to(at + AWAY, 0.001, { y: 0 });
    } else ways[who].to(comes ? at + 0.002 : at, comes ? AWAY - 0.002 : STEP, place(PLACES[where]!), comes ? 'out' : 'soft');
  }

  // the pile of events that are not written yet
  const written: number[] = [];
  const pile: { at: number; high: number }[] = [{ at: 0, high: 0 }];
  const flying: { from: number; there: number; high: number }[] = [];
  for (const { who, turn, at, to: ends } of visits) {
    const high = () => pile.at(-1)!.high;
    for (let i = 0; i < (turn?.events ?? 0); i += 1) {
      if (who === 'notes') {
        const moment = at + 0.1 + (i * (ends - at - 0.15)) / turn!.events;
        written.push(moment);
        pile.push({ at: moment, high: high() - 1 });
      } else {
        const from = at + 0.15 + (i * (ends - at - 0.55)) / turn!.events;
        flying.push({ from, there: from + 0.4, high: high() });
        pile.push({ at: from + 0.4, high: high() + 1 });
      }
    }
  }
  sure('line', pile.at(-1)!.high === 0 && written.length === 12);

  // the timer: it is impatient, and when the line is empty it hops to the runway and rings
  const [shakes, hops, ring] = [new Track(), new Track(), visits.at(-1)!];
  for (let at = 1.6; at < opens - 1; at += 3.4) for (let i = 0; i < 6; i += 1) shakes.to(at + i * 0.07, 0.07, { r: i === 5 ? 0 : i % 2 ? 6 : -6 });
  for (let i = 0; i < 14; i += 1) shakes.to(ring.at + 0.1 + i * 0.08, 0.08, { r: i === 13 ? 0 : i % 2 ? 8 : -8 });
  for (let i = 0; i < 3; i += 1) hops.to(opens + 0.25 + i * 0.25, 0.125, { y: -13 }, 'out').to(opens + 0.375 + i * 0.25, 0.125, { y: 0 }, 'in');
  ways.timer.to(opens + 0.25, 0.75, place(PLACES[0]!), 'even').to(seconds - 0.4, 0.35, { o: 0 });

  const spans = (which: (one: Visit) => boolean) => Track.spans(visits.filter(which).map(({ at, to }) => [at, to] as const));
  const draw = (follow: Moves) => {
    const plane = (who: 'flow' | 'other', picture: string) => `<g ${follow(ways[who])}><g ${follow(lifts[who]!)}>${thing('plane', picture)}</g></g>`;
    const shade = (who: 'flow' | 'other') => `<g ${follow(ways[who])}>${thing('shade', pictures.shade)}</g>`;
    const named = (who: Who, text: string, at: readonly [number, number]) => `<g ${follow(ways[who])}>${label(text, at)}</g>`;
    // red lamps lie in the ground in front of the runway: nobody goes over them while somebody else is on it
    const stops = new Track({ o: 1 });
    for (const { at } of visits.slice(1, -1)) stops.to(at - STEP, 0.06, { o: 0 }).to(at - 0.08, 0.08, { o: 1 });
    stops.to(opens - STEP, 0.06, { o: 0 }).to(seconds - 0.1, 0.05, { o: 1 });
    const glow = (at: At, colour: string, r: number) => to(at, `<circle r="${r}" fill="url(#glow-${colour})"/>`);
    const bar = Array.from({ length: 6 }, (_, i) => glow([(i - 2.5) * 14.2, 30, 2], 'red', 11)).join('');

    const highest = Math.max(...pile.map(({ high }) => high));
    const [px, py] = seen(PILE!);
    const slots = Array.from({ length: highest }, (_, slot) => {
      const lies = Track.spans(pile.flatMap(({ at, high }, i) => (high > slot ? [[at, pile[i + 1]!.at] as const] : [])), { on: 0.02, off: 0.02 });
      return `<g ${follow(lies)}><g transform="translate(${n(px)} ${n(py - slot * PAPER)}) rotate(${[0, 3, -2, 4, -3][slot % 5]})">${slip}</g></g>`;
    }).join('');
    const feeds = new Track({ o: 0 });
    const [sx, sy] = seen(SLOT!);
    for (const at of written) {
      const { high } = pile.findLast((one) => one.at <= at)!;
      feeds.to(at, 0.001, { x: px, y: py - high * PAPER, s: 1, sy: 1, o: 1 }).to(at + 0.01, 0.28, { x: sx, y: sy - 9 }).to(at + 0.3, 0.14, { y: sy, sy: 0.1, o: 0 }, 'in');
    }
    const wagon = `<g ${follow(ways.notes)}>${thing('cart', pictures.cart)}${slots}<g ${follow(feeds)}>${slip}</g><g ${follow(spans(({ who }) => who === 'notes'))}>${glow([0, -29, 46], 'green', 13)}</g></g>`;

    const flies = flying.map(({ from, there, high }) => {
      const [cx, cy] = seen([0, -70, 14]);
      const { x, y } = ways.notes.look(there);
      const track = new Track({ o: 0, x: cx, y: cy, s: 0.5 }).to(from, 0.08, { o: 1 }).to(from + 0.08, 0.32, { x: x + px, y: y + py - high * PAPER, s: 1 }, 'out').to(there, 0.02, { o: 0 });
      return `<g ${follow(track)}>${slip}</g>`;
    }).join('');

    /** What somebody does on the runway is written over them. */
    const says = visits.flatMap(({ who, turn, at, to: ends }) => {
      if (!turn && ends - at < 1) return [];
      const text = !turn ? `result at ${result} ms` : turn.step ? `runs ${turn.step}` : { notes: `writes ${turn.events} notes`, other: 'does a bit of it', timer: 'rings, at last', flow: '' }[who];
      const w = wide(text, 15);
      const pops = new Track({ o: 0, y: 12, s: 0.6 }).to(at, 0.3, { o: 1, y: 0, s: 1 }, 'back').to(ends - 0.12, 0.2, { o: 0, y: -6 }, 'in');
      return [to([PLACES[0]![0], PLACES[0]![1]!, who === 'timer' ? 84 : 58], `<g class="${turn ? 'does-now' : 'does-now good'}" ${follow(pops)}><path d="M0 0V-14"/><rect x="${n(-w / 2)}" y="-40" width="${n(w)}" height="27" rx="4"/><text y="-21.300">${safe(text)}</text></g>`)];
    }).join('');

    const [left, top] = FRAMES.field;
    return `<defs>${[['red', '#ff4a2e'], ['green', '#4bff8f']].map(([name, colour]) => `<radialGradient id="glow-${name}"><stop stop-color="#fff"/><stop offset=".22" stop-color="${colour}"/><stop offset=".45" stop-color="${colour}" stop-opacity=".5"/><stop offset="1" stop-color="${colour}" stop-opacity="0"/></radialGradient>`).join('')}</defs>`
      + `<g transform="translate(${-left} ${-top})">${NAME}<g ${follow(stops)}>${bar}</g>`
      + `${shade('flow')}${shade('other')}${plane('flow', pictures.plane)}${plane('other', pictures.blue)}${wagon}`
      + `<g ${follow(ways.timer)}><g ${follow(hops)}><g ${follow(shakes)}>${thing('clock', pictures.clock)}</g></g></g>`
      + `${named('flow', 'the flow', [34, 56])}${named('other', 'another request', [34, 56])}${named('notes', 'the notes', [26, 58])}${named('timer', 'a timer', [4, 34])}${flies}${says}</g>`;
  };

  // the same turns on a line of ms: how far it is played
  const whole = ring.turn!.to;
  const over = (look: 'open' | 'pan', far: number) => {
    const track = new Track({ [look]: 0 });
    for (const { at, to: ends, turn } of visits) if (turn) track.to(at, ends - at, { [look]: (turn.to / whole) * far }, 'even');
    return track.to(seconds - 0.35, 0.3, { [look]: 0 });
  };
  const done = visits.at(-2)!;
  return {
    picture: drawing(EMBER, [FRAMES.field[2], FRAMES.field[3]], seconds, draw),
    still: visits.find(({ who }) => who === 'notes')!.at + 0.75,
    turns, result, stats, whole,
    played: over('open', 1),
    head: over('pan', -100),
    /** When each of the five things that the page says about the line can be seen. */
    rules: [
      spans(({ turn }) => Boolean(turn?.step)),
      spans(({ who }) => who === 'notes'),
      spans(({ who, turn }) => who === 'other' || turn?.step === 'Send'),
      spans((one) => one === done),
      spans(({ who }) => who === 'timer'),
    ],
  };
}
