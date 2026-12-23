/**
 * JavaScript has one pair of hands: the step and a recorder on the same thread both need them. This draws who has them
 * when, for each way to attach a slow recorder. The times are those of `race.ts`.
 */
import { flat, Scene, seen, type At, type World } from '../motion/iso.ts';
import { OWNER, person, SECOND } from '../motion/person.ts';
import { Track } from '../motion/track.ts';
import { sure } from '../kinds/tape.ts';
import { race, type Race, type Way } from '../recorders/race.ts';
import { reels } from './reels.ts';
import type { Picture } from '../motion/iso.ts';

/** The pictures are this much slower than the race: seconds for one ms. */
const SLOW = 0.31;
/** The moment of the picture for a moment of the race. */
export const when = (ms: number) => 0.5 + ms * SLOW;

const WORLDS: Readonly<Record<Way, World>> = {
  inline: { near: '#78381b', far: '#2a0f07', top: '#b15b31', left: '#58240e', right: '#7e3d1d', edge: '#ffc29a' },
  deferred: { near: '#135885', far: '#04203a', top: '#2379b1', left: '#0a3a5b', right: '#15547e', edge: '#9ad8ff' },
  worker: { near: '#116035', far: '#052a18', top: '#1e844d', left: '#093f23', right: '#106035', edge: '#8df0ba' },
};
const PLACES: Readonly<Record<string, { readonly block: At; readonly stand: At }>> = {
  Charge: { block: [-70, -74], stand: [-46, -126] },
  Send: { block: [66, -74], stand: [90, -126] },
  recorder: { block: [-52, 66], stand: [22, 58] },
};
const QUEUE: At = [72, 74];

export interface Hands { readonly race: Race; readonly picture: Picture; readonly still: number }

function draw(run: Race, long: number): Hands {
  const { way, spans, events, done } = run;
  const s = new Scene(WORLDS[way]);
  s.way([[[-206, -74], [206, -74]]]);
  const steps = new Map(['Charge', 'Send'].map((name) => [name, s.block(PLACES[name]!.block, name, { w: 92, d: 58 })]));
  const [desk, stand] = [PLACES['recorder']!.block, PLACES['recorder']!.stand];
  const recorder = s.block(desk, 'Recorder', { w: 108, d: 70, h: 20, back: 21, kind: 'deck' });
  const tray = { w: 58, d: 104, h: 6, back: 36, kind: 'tray' };
  if (way === 'inline') s.room(QUEUE, tray);
  else s.block(QUEUE, 'Queue', tray);

  // the first pair of hands goes to where the work is; in a wait it stands beside the step
  const mine = spans.filter(({ hands }) => hands === 1).sort((a, b) => a.from - b.from);
  const [x, y] = seen(PLACES['Charge']!.stand);
  const walks = new Track({ x, y });
  let at = 'Charge';
  const go = (to: string, moment: number) => {
    if (to === at) return;
    const [nx, ny] = seen(PLACES[to]!.stand);
    walks.to(when(moment), 0.28, { x: nx, y: ny });
    at = to;
  };
  let free = 0;
  for (const { what, from, to, of } of mine) {
    if (what === 'wait') {
      // a wait needs no hands: they stay with the step only when nothing else wants them
      if (!mine.some((other) => other.what === 'note' && other.from < to && other.to > from)) go(of, from);
      steps.get(of)!.bar = [when(from), when(to)];
      const [bx, by] = PLACES[of]!.block;
      s.sign([bx - 34, by - 2, 13], 'asks the bank', when(from) + 0.05, when(to) - 0.05, 'json');
      continue;
    }
    go(what === 'note' ? 'recorder' : of, from);
    if (what === 'step') steps.get(of)!.works.push([when(from) + 0.05, Math.max(when(from) + 0.3, when(to))]);
    free = to;
  }
  go('Send', Math.max(free, done));
  const cheers = new Track().to(when(done) + 0.35, 0.3, { r: -150 }, 'back').to(when(done) + 1.5, 0.4, { r: 0 });
  s.add('air', [0, 0], (follow) => `<g ${follow(walks)}>${person({ ...OWNER, arm: follow(cheers) })}</g>`, 60);
  if (way === 'worker') s.thing(stand, person(SECOND));

  // a slip for each event: made in the step, put in the queue, fed to the recorder
  const notes = spans.filter(({ what }) => what === 'note');
  sure('hands', notes.length === events.length && notes.every(({ of }, i) => of === String(i + 1)));
  const turns = new Track();
  notes.forEach(({ from, to }, i) => {
    recorder.works.push([when(from) + 0.12, when(to) - 0.08]);
    turns.to(when(from) + 0.15, when(to) - when(from) - 0.2, { r: 200 * (i + 1) });
    const { at: made, step } = events[i]!;
    const [[sx, sy], [qx, qy], [rx, ry]] = [seen([...PLACES[step]!.block, 13] as unknown as At), seen([QUEUE[0], QUEUE[1] - 4 + (i % 2) * 28, 6]), seen([desk[0], desk[1] + 12, 24])];
    const slip = new Track({ o: 0, x: sx, y: sy, s: 0.5 }).to(when(made), 0.12, { o: 1, s: 1 }, 'out');
    if (way !== 'inline') slip.to(when(made) + 0.12, 0.26, { x: qx, y: qy });
    slip.to(Math.max(when(from), when(made) + 0.4), 0.34, { x: rx, y: ry }).to(Math.max(when(from), when(made) + 0.4) + 0.4, 0.3, { o: 0, s: 0.4 }, 'in');
    s.add('air', [0, 0], (follow) => `<g ${follow(slip)}>${flat([0, 0], `<rect class="slip" x="-16" y="-12" width="32" height="24" rx="3"/><text class="digit" y="5">${i + 1}</text>`)}</g>`, 40);
  });
  s.add('stands', desk, (follow) => reels([desk[0], desk[1] + 11, 20], () => follow(turns)), 120);

  const [ex, ey] = PLACES['Send']!.block;
  s.sign([ex - 30, ey - 2, 13], `result at ${done} ms`, when(done), long - 0.35, 'yes');
  return { race: run, picture: s.done(0, long), still: when(spans.find(({ what }) => what === 'wait')!.from + 5) };
}

/** The three ways side by side. They have one time scale and the same length. */
export async function hands(): Promise<{ readonly ways: readonly Hands[]; readonly end: number }> {
  const races = [await race('inline'), await race('deferred'), await race('worker')];
  const end = Math.max(...races.flatMap(({ done, noted }) => [done, noted]));
  return { ways: races.map((run) => draw(run, when(end) + 2.4)), end };
}
