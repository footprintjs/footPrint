/**
 * The turns as a picture: one counter with one pair of hands, the line in front of it, and a rope for the timer. The
 * line is a plain one, first come, first served. The real order of the turns has to follow from it, or there is no page.
 */
import { flat, Scene, seen, type At, type World } from '../motion/iso.ts';
import { CUSTOMER, OWNER, person, SECOND } from '../motion/person.ts';
import { Track } from '../motion/track.ts';
import { reels } from '../listen/reels.ts';
import { sure } from '../shapes/tape.ts';
import { takeTurns, type Turn, type Who } from './run.ts';

const WORLD: World = { near: '#7d1c39', far: '#1f050d', top: '#a8385a', left: '#571026', right: '#7c1b38', edge: '#ffb3c6' };
const COUNTER: At = [-10, -116];
/** The places in the line, from the counter to its end, and the way around it. */
const PLACES: readonly At[] = [[-10, -36], [-10, 26], [-10, 88]];
const LANE = -72;
const PARKED: At = [LANE - 4, 34];
const ROPE = [[72, -22], [146, -22]] as const;
const CLOCK: At = [109, 18];
/** Seconds: to step up in the line, to walk around it, and to say that nothing has to be done yet. */
const [STEP, AROUND, BLINK] = [0.4, 0.78, 0.38];

/** A stay at the counter. The flow is sometimes there without a turn of its own: it only gets the next step ready. */
export interface Visit { readonly who: Who; readonly turn?: Turn; readonly at: number; readonly to: number }

const long = ({ who, step, events }: Turn) => (step ? 0.9 + events * 0.12 : { flow: 1, notes: 1.15, other: 0.65, timer: 1.4 }[who]);

export async function line() {
  const { turns, result, stats } = await takeTurns();
  const s = new Scene(WORLD, null);
  s.room(PLACES[2]!, { w: 84, d: 46, h: 10 });
  s.room([LANE, PLACES[2]![1]], { w: 30, d: 30, h: 50 });
  s.room(CLOCK, { w: 60, d: 20, h: 60 });
  s.room([COUNTER[0], COUNTER[1] - 34], { w: 26, d: 10, h: 56 });
  const visits: Visit[] = [];

  // everybody's way: along the line, around it, and away
  const starts: Record<Who, At> = { flow: PLACES[0]!, other: PLACES[1]!, notes: PARKED, timer: CLOCK };
  const ways = Object.fromEntries(Object.entries(starts).map(([who, at]) => { const [x, y] = seen(at); return [who, new Track({ o: 0, x, y }).to(0.05, 0.35, { o: 1 })]; })) as Record<Who, Track>;
  const go = (who: Who, at: number, ...legs: readonly (readonly [to: At, long: number])[]) => {
    for (const [to, time] of legs) {
      const [x, y] = seen(to);
      ways[who].to(at, time, { x, y }, legs.length > 1 ? 'even' : 'soft');
      at += time;
    }
  };

  let t = 0.9;
  const queue: Who[] = ['flow', 'other'];
  const visit = (who: Who, stays: number, turn?: Turn) => { visits.push({ who, at: t, to: t + stays, ...(turn && { turn }) }); t += stays; };
  /** The first one in the line goes, to its end or away, and the others step up. */
  const next = (again: boolean) => {
    const who = queue.shift()!;
    if (again) {
      const [[, y], end] = [PLACES[0]!, PLACES[queue.length]!];
      go(who, t, [[LANE, y], AROUND * 0.24], [[LANE, end[1]], AROUND * 0.48], [end, AROUND * 0.28]);
      queue.push(who);
    } else if (who === 'notes') go(who, t, [[LANE, PLACES[0]![1]], 0.25], [PARKED, 0.5]);
    else {
      go(who, t, [[LANE - 40, PLACES[0]![1]], 0.5]);
      ways[who].to(t + 0.3, 0.3, { o: 0 });
    }
    queue.slice(0, again ? -1 : undefined).forEach((one, i) => go(one, t, [PLACES[i]!, STEP]));
    t += STEP;
  };

  const left = { other: turns.filter(({ who }) => who === 'other').length };
  for (const turn of turns.filter(({ who }) => who !== 'timer')) {
    while (queue[0] !== turn.who) {
      sure('line', queue[0] === 'flow');
      visit('flow', BLINK);
      next(true);
    }
    if (turn === turns[0]) {
      // the first event puts the notes in the line
      go('notes', t + 0.35, [PLACES[2]!, STEP]);
      queue.push('notes');
    }
    visit(turn.who, long(turn), turn);
    if (turn.who === 'other') left.other -= 1;
    next(turn.who === 'flow' || (turn.who === 'notes' ? turn.left : left.other) > 0);
  }
  sure('line', queue.join() === 'flow');
  visit('flow', 1.5);
  const done = visits.at(-1)!;
  next(false);
  // nobody stands in the line any more, so the rope goes
  const opens = t;
  t += 0.45;
  go('timer', opens + 0.25, [[CLOCK[0], PLACES[0]![1]], 0.35], [PLACES[0]!, 0.4]);
  t += 0.6;
  const ring = turns.at(-1)!;
  sure('line', ring.who === 'timer' && ring.from === result);
  visit('timer', long(ring), ring);
  const seconds = t + 1.6;
  for (const who of ['notes', 'timer'] as const) ways[who].to(seconds - 0.4, 0.35, { o: 0 });

  // the counter, and JavaScript behind it
  const carpet = [[[PLACES[0]![0], -96], [PLACES[0]![0], 122]]] as const;
  s.way(carpet, 'carpet edge');
  s.way(carpet, 'carpet');
  const counter = s.block(COUNTER, '', { w: 152, d: 40, h: 26 });
  s.add('stands', COUNTER, () => onWall([COUNTER[0] + 40, COUNTER[1] + 20, 8], 'JavaScript', 'on-wall large'), 1);
  counter.works.push(...visits.map(({ at, to }) => [at, to] as const));
  const waves = new Track();
  for (const { at, to, turn } of visits) if (turn) waves.to(at + 0.05, 0.22, { r: -125 }, 'back').to(to - 0.2, 0.2, { r: 0 });
  s.add('stands', [COUNTER[0], COUNTER[1] - 34], (follow) => { const [x, y] = seen([COUNTER[0], COUNTER[1] - 34]); return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">${person({ ...OWNER, arm: follow(waves) })}</g>`; });
  const above: At = [COUNTER[0] - 6, COUNTER[1] - 40, 46];
  for (const { who, turn, at, to } of visits) {
    if (!turn && who === 'flow' && to - at < 1) continue;
    const says = !turn ? `result at ${result} ms` : turn.step ? `runs ${turn.step}` : { notes: `writes ${turn.events} notes`, other: 'does a bit of it', timer: 'rings, at last', flow: '' }[who];
    s.sign(above, says, at, to - 0.12, turn ? 'paper' : 'yes');
  }

  // who stands in the line
  // their names lie over everything, because one of them may stand in front of another
  const name = (who: Who, text: string, y: number) => s.add('air', [0, 0], (follow) => `<g ${follow(ways[who])}><text class="who" y="${y}">${text}</text></g>`, 1000);
  const figure = (who: Who, draw: (follow: (track: Track) => string) => string, depth: number) => s.add('air', [0, 0], (follow) => `<g ${follow(ways[who])}>${draw(follow)}</g>`, depth);
  figure('flow', () => person(SECOND), 0);
  figure('other', () => person(CUSTOMER), 1);
  name('flow', 'the flow', -58);
  name('other', 'another request', -58);
  name('timer', 'a timer', 17);

  // the notes: a recorder on wheels, with the pile of events that are not written yet
  const turning = new Track();
  let turned = 0;
  const written: { at: number }[] = [];
  const pile: { at: number; high: number }[] = [{ at: 0, high: 0 }];
  for (const { who, turn, at, to } of visits) {
    if (who === 'notes') {
      const each = (to - at - 0.15) / turn!.events;
      for (let i = 0; i < turn!.events; i += 1) {
        const moment = at + 0.1 + i * each;
        written.push({ at: moment });
        pile.push({ at: moment, high: pile.at(-1)!.high - 1 });
        turning.to(moment, each, { r: (turned += 170) });
      }
    } else if (turn?.step) {
      const each = (to - at - 0.55) / turn.events;
      for (let i = 0; i < turn.events; i += 1) {
        const [from, there] = [at + 0.15 + i * each, at + 0.15 + i * each + 0.4];
        const { x, y } = ways.notes.look(there);
        const [cx, cy] = seen([COUNTER[0] - 40, COUNTER[1] + 6, 30]);
        const flies = new Track({ o: 0, x: cx, y: cy, s: 0.6 }).to(from, 0.08, { o: 1 }).to(from + 0.08, 0.32, { x: x + 21, y: y - 31 - pile.at(-1)!.high * 3, s: 1 }, 'out').to(there, 0.02, { o: 0 });
        s.add('air', [0, 0], (follow) => `<g ${follow(flies)}>${slip}</g>`, 60);
        pile.push({ at: there, high: pile.at(-1)!.high + 1 });
      }
    }
  }
  sure('line', pile.at(-1)!.high === 0 && written.length === 12);
  const highest = Math.max(...pile.map(({ high }) => high));
  const slots = Array.from({ length: highest }, (_, slot) => Track.spans(pile.flatMap(({ at, high }, i) => (high > slot ? [[at, pile[i + 1]!.at] as const] : [])), { on: 0.02, off: 0.02 }));
  const feeds = new Track({ o: 0 });
  written.forEach(({ at }) => { const { high } = pile.filter((one) => one.at <= at).at(-1)!; feeds.to(at, 0.001, { x: 21, y: -31 - high * 3, s: 1, o: 1 }).to(at + 0.01, 0.3, { x: -14, y: -35 }).to(at + 0.31, 0.12, { s: 0.3, o: 0 }, 'in'); });
  const notes = new Scene(WORLD).block([0, 0], '', { w: 84, d: 46, h: 18, kind: 'deck' });
  notes.works.push(...visits.filter(({ who }) => who === 'notes').map(({ at, to }) => [at, to] as const));
  const place = (x: number, y: number, inner: string) => `<g transform="translate(${x} ${y})">${inner}</g>`;
  figure('notes', (follow) => [
    ...[[-24, 20], [28, 20], [32, -16]].map((at) => { const [x, y] = seen([at[0]!, at[1]!, 1]); return `<ellipse class="wheel" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="6" ry="7"/>`; }),
    notes.draw(follow),
    reels([-16, 0, 19], () => follow(turning)),
    onWall([0, 23, 4.5], 'the notes', 'on-wall'),
    ...slots.map((slot, i) => `<g ${follow(slot)}>${place(21, -31 - i * 3, slip)}</g>`),
    `<g ${follow(feeds)}>${slip}</g>`,
  ].join(''), 2);

  // the timer, behind its rope
  const post = ([x, y]: readonly [number, number]) => s.thing([x, y], '<ellipse rx="8" ry="4.5" fill="#8a5a14"/><path d="M0 0V-27" stroke="#e8b23a" stroke-width="3.5"/><circle cy="-29" r="4.4" fill="#ffd970"/>', undefined, 'air', 3);
  const [[ax, ay], [bx, by]] = [seen([...ROPE[0], 25]), seen([...ROPE[1], 25])];
  const rope = new Track().to(opens, 0.35, { line: 0 }).to(seconds - 0.05, 0.001, { line: 1 });
  ROPE.forEach(post);
  s.add('air', [0, 0], (follow) => `<path class="rope" d="M${ax.toFixed(1)} ${ay.toFixed(1)}Q${((ax + bx) / 2).toFixed(1)} ${((ay + by) / 2 + 22).toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}" pathLength="1" ${follow(rope)}/>`, 4);
  const shakes = new Track();
  for (let at = 1.6; at < opens - 1; at += 3.4) for (let i = 0; i < 6; i += 1) shakes.to(at + i * 0.07, 0.07, { r: i === 5 ? 0 : i % 2 ? 9 : -9 });
  const rings = visits.at(-1)!;
  for (let i = 0; i < 14; i += 1) shakes.to(rings.at + 0.1 + i * 0.08, 0.08, { r: i === 13 ? 0 : i % 2 ? 11 : -11 });
  figure('timer', (follow) => `<ellipse rx="13" ry="6" fill="#000" opacity=".3"/><g ${follow(shakes)}><path d="M-6 -1L-4 -9M6 -1L4 -9" stroke="#f7f1df" stroke-width="3.5" stroke-linecap="round"/><path d="M-13 -35A7 7 0 0 1 -3 -41ZM13 -35A7 7 0 0 0 3 -41Z" fill="#ffc83a"/><circle cy="-23" r="15.5" fill="#8ea6ff"/><circle cy="-23" r="11.5" fill="#f7f1df"/><path d="M0 -31V-23L5.500 -20" fill="none" stroke="#1b2350" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></g>`, 5);

  // the same turns on a line of ms: how far it is played
  const whole = ring.to;
  const over = (look: 'open' | 'pan', to: number) => {
    const track = new Track({ [look]: 0 });
    for (const { at, to: ends, turn } of visits) if (turn) track.to(at, ends - at, { [look]: (turn.to / whole) * to }, 'even');
    return track.to(seconds - 0.35, 0.3, { [look]: 0 });
  };
  const lit = (which: (one: Visit) => boolean) => Track.spans(visits.filter(which).map(({ at, to }) => [at, to] as const));

  return {
    picture: s.done(0, seconds),
    still: visits.find(({ who }) => who === 'notes')!.at + 0.75,
    turns, result, stats, whole,
    played: over('open', 1),
    head: over('pan', -100),
    /** When each of the five things that the page says about the line can be seen. */
    rules: [
      lit(({ turn }) => Boolean(turn?.step)),
      lit(({ who }) => who === 'notes'),
      lit(({ who, turn }) => who === 'other' || turn?.step === 'Send'),
      lit((one) => one === done),
      lit(({ who }) => who === 'timer'),
    ],
  };
}

/** Words on the side of a block that looks to the lower left. */
function onWall(at: At, text: string, kind: string): string {
  const [x, y] = seen(at);
  return `<text class="${kind}" transform="matrix(0.866 0.5 0 1 ${x.toFixed(1)} ${y.toFixed(1)})">${text}</text>`;
}

/** An event on its way: a small sheet that lies flat. */
const slip = flat([0, 0], '<rect class="slip" x="-13" y="-10" width="26" height="20" rx="3"/><path class="slip-text" d="M-7 -3H7M-7 3H3"/>');
