/** Two tries fail, the third one gets its answer. The wait between them grows. */
import { Scene, stay, type At } from '../motion/iso.ts';
import { Track } from '../motion/track.ts';
import { again } from './charts.ts';
import { order, sentence, sure, tape } from './tape.ts';
import type { Shown } from './shapes.ts';
import { WORLDS } from './worlds.ts';

export async function againPicture(): Promise<Shown> {
  let asked = 0;
  const run = await tape(again(async () => {
    asked += 1;
    if (asked < 3) throw new Error('the bank did not answer');
    return true;
  }));
  sure('again', order(run, 'onAttempt').length === 3 && order(run, 'onCommit').filter((id) => id === 'charge').length === 1);

  const s = new Scene(WORLDS.again);
  s.way([[[-190, 0], [210, 0]]]);
  const line: readonly (readonly At[])[] = [[[-10, 0], [-10, -140]]];
  s.way(line, 'cable');
  s.block([-10, -140], 'Bank', { w: 74, d: 60, h: 34, back: 0 });
  const charge = s.block([-10, 0], 'Charge', { w: 92, d: 66, back: 18 });
  const tries = [0, 1.5, 3.5] as const; // the waits are 1 and 2 parts long, as in the chart
  const [, there] = s.walk([[-190, 0], stay(charge, 4.3), [206, 0]], 0.1);
  const shake = new Track();
  const waits: [number, number][] = [];
  tries.forEach((after, i) => {
    const [at, ok] = [there! + 0.1 + after, i === 2];
    const beam = new Track({ line: 0 }).to(at, 0.35, { line: 1 }, 'out').to(at + 0.45, 0.01, { line: 1 }).to(at + 0.46, 0.2, { o: 0 });
    s.way(line, ok ? 'beam good' : 'beam bad', beam);
    if (!ok) for (let k = 0; k < 4; k += 1) shake.to(at + 0.36 + k * 0.06, 0.06, { x: k === 3 ? 0 : k % 2 ? -3 : 3 }, 'even');
    s.sign(charge, `try ${i + 1} ${ok ? '✓' : '✗'}`, at + 0.36, at + (ok ? 1.6 : [1.35, 1.85][i]!), ok ? 'yes' : 'no');
    if (ok) return;
    const wait: readonly (readonly At[])[] = [[[-66, 50], [[-24, 18][i]!, 50]]];
    const [from, to] = [at + 0.5, at + [1.4, 1.9][i]!];
    waits.push([from, to]);
    s.way(wait, 'waits', new Track({ o: 0 }).to(from, 0.1, { o: 1 }).to(to, 0.15, { o: 0 }));
    s.way(wait, 'wait', new Track({ line: 0 }).to(from, to - from, { line: 1 }, 'even').to(to, 0.15, { o: 0 }));
  });
  charge.moves = shake;
  return {
    picture: s.done(),
    still: there! + 0.1 + tries[1] + 0.8,
    lines: tries.map((after, i) => [there! + 0.5 + after, sentence(run, 'attempt', 'charge', i).replace(/ in \d+ms(?= \(|\.)/, '')]),
    lit: [["'Charge the card'", charge.works], ['bank(scope', tries.map((after) => [there! + 0.1 + after, there! + 0.55 + after] as const)], ['.retry(', waits]],
  };
}
