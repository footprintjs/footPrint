/** The plane still stands at the start. The limits of all steps are added up, they fit into the time it has, and only then it flies. */
import { sure } from '../../kinds/tape.ts';
import { Scene, stay, under, type At } from '../../motion/iso.ts';
import { Track } from '../../motion/track.ts';
import { WORLDS } from '../../shapes/worlds.ts';
import { budget } from '../samples/know-how-long-it-may-take.ts';
import type { Seen } from '../pictures.ts';

const ms = (value: number) => `${value.toLocaleString('en-US')} ms`;
const NAMES: Readonly<Record<string, string>> = { order: 'Take the order', charge: 'Charge the card', send: 'Send it' };

export async function draw(): Promise<Seen> {
  const path = budget.criticalPath.map(({ stageId, attempts, timeoutMs, backoffMs, worstMs }) => ({ name: NAMES[stageId]!, tries: attempts, limit: timeoutMs!, waits: backoffMs, worst: worstMs! }));
  const whole = budget.worstCaseMs!;
  sure('know-how-long-it-may-take', path.length === 3 && path.every(({ name, tries, limit, waits, worst }) => Boolean(name) && worst === tries * limit + waits) && whole === path.reduce((sum, { worst }) => sum + worst, 0) && !budget.over);

  const s = new Scene(WORLDS.together);
  const [a, b, c] = [under(-116, -66), under(14, 9), under(122, -53)];
  const [from, to]: At[] = [under(-206, -118), under(214, -106)];
  s.way([[from!, a, b, c, to!]]);
  const pad = s.block(from!, '', { w: 46, d: 46, h: 6, kind: 'pad' });
  const blocks = [s.block(a, path[0]!.name, { w: 122 }), s.block(b, path[1]!.name, { w: 128 }), s.block(c, path[2]!.name, { w: 92 })];

  // one bar as long as the time it has, and on it each try, one after the other
  const [LEFT, LONG, HIGH] = [-186, 372, 14];
  const x = (value: number) => Math.round((value / budget.budgetMs!) * LONG * 10) / 10;
  let [t, gone] = [0.9, 0];
  const parts = path.flatMap(({ tries, limit, waits, worst }, i) => {
    blocks[i]!.works.push([t, t + 0.9]);
    s.sign(blocks[i]!, tries > 1 ? `${tries} × ${ms(limit)} + ${ms(waits)}` : ms(worst), t, t + 1.15);
    const bits = Array.from({ length: tries }, (_, k) => {
      const at = gone + k * (limit + waits / Math.max(1, tries - 1));
      return { at, long: limit, when: t + 0.1 + k * 0.26 };
    });
    gone += worst;
    t += 1.35;
    return bits;
  });
  const fits = t;
  s.keeps(LEFT, 76, LEFT + LONG, 124);
  s.thing(under(LEFT, 96), (follow) => {
    const bits = parts.map(({ at, long, when }) => `<g transform="translate(${x(at)} 0)"><rect class="try" width="${Math.max(3, x(long) - 1)}" height="${HIGH}" rx="2" ${follow(new Track({ sx: 0 }).to(when, 0.3, { sx: 1 }))}/></g>`).join('');
    const sum = `<g ${follow(new Track({ o: 0 }).to(fits - 0.3, 0.3, { o: 1 }))}><path class="end" d="M${x(whole)} -4V${HIGH + 4}"/><text class="says" x="${x(whole)}" y="-10" text-anchor="end">at most ${ms(whole)}</text></g>`;
    return `<g class="budget"><rect class="all" width="${LONG}" height="${HIGH}" rx="3"/>${bits}${sum}<text x="${LONG}" y="${HIGH + 16}" text-anchor="end">you have ${ms(budget.budgetMs!)}</text></g>`;
  }, undefined, 'air', 300);
  // it waits on its pad until the sum is known
  s.walk([stay(pad, fits + 0.2), ...blocks.map((block) => stay(block, 0.35)), to!], 0);
  pad.works.length = 0;
  return { picture: s.done(0.8), still: fits + 0.1 };
}
