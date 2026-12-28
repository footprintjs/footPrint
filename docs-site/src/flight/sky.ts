/** The sky that the run flies through: one sign for each step, in a wide and in a narrow picture with the same moments. */
import { drawing, safe, type Moves, type Picture, type World } from '../motion/iso.ts';
import { Track } from '../motion/track.ts';
import { drawn, plane } from './fold.ts';
import type { Moment } from './run.ts';
import { bit, placed, tail, thread } from './tail.ts';
import { BEAT, flownWay, inkOf, line, PLANS, pose, WALK, type Plan, type Times } from './way.ts';

const EMBER: World = { near: '#a2431c', far: '#3d1109', top: '#cf6430', left: '#6b260f', right: '#96401b', edge: '#ffc7a1' };

/** The moment of each event in the picture. The way to a step comes before its first event. */
export function moments(events: readonly Moment[]): Times & { readonly at: readonly number[] } {
  const at: number[] = [];
  const stays: [number, number][] = [];
  let t = 0.5;
  events.forEach(({ step }, i) => {
    if (step && step !== events[i - 1]?.step) {
      t += WALK - BEAT / 2;
      stays.push([t - 0.1, t]);
    }
    at.push(t);
    t += BEAT;
    if (step) stays.at(-1)![1] = t - 0.1;
  });
  const failed = at[events.findIndex(({ hook, what }) => hook === 'onAttempt' && what.endsWith('failed'))]!;
  const again = at[events.findIndex(({ hook }) => hook === 'onStageRetry')]!;
  return { at, stays, storm: [failed - 0.1, again + 0.5], end: Math.ceil((t + 2.4) * 10) / 10 };
}

const n = (value: number) => String(Math.round(value * 10) / 10);

/** A sign in the shape of its step: a box, or six sides for a decision. */
function sign([x, y]: readonly [number, number], name: string, letter: number, fork: boolean): { svg: string; wide: number; high: number } {
  const [wide, high] = [name.length * letter * 0.56 + letter * 1.7, letter * 2.1];
  const [w, h, tip] = [wide / 2, high / 2, letter * 0.95];
  const d = fork
    ? `M${n(-w - tip * 0.6)} 0L${n(tip * 0.4 - w)} ${n(-h)}H${n(w - tip * 0.4)}L${n(w + tip * 0.6)} 0L${n(w - tip * 0.4)} ${n(h)}H${n(tip * 0.4 - w)}Z`
    : `M${n(-w)} ${n(-h)}H${n(w)}V${n(h)}H${n(-w)}Z`;
  return { wide: w + (fork ? tip * 0.6 : 0), high: h, svg: `<path class="${fork ? 'asks' : 'does'}" d="${d}"/><text class="says" y="${n(letter * 0.35)}" font-size="${letter}">${safe(name)}</text>` };
}

function draw(plan: Plan, events: readonly Moment[], follow: Moves, still: number, name: string, weather: string): string {
  const times = moments(events);
  const { at, stays, storm, end } = times;
  const narrow = plan.size[0] < 600;
  const letter = narrow ? 13 : 17;
  const steps = events.flatMap(({ step, name: called }, i) => (step && step !== events[i - 1]?.step ? [{ step, called }] : []));
  const put = ([x, y]: readonly [number, number], inner: string) => `<g transform="translate(${x} ${y})">${inner}</g>`;
  const [sx, sy] = plan.signs[2]!;
  const size = narrow ? 104 : 210;
  const comes = new Track({ o: 0, x: 50 }).to(storm[0] - 0.75, 0.6, { o: 1, x: 0 }, 'out').to(storm[1] + 0.1, 0.7, { o: 0, x: 40 }, 'in');
  const flash = new Track({ o: 0 }).to(storm[0], 0.06, { o: 1 }).to(storm[1] - 0.2, 0.2, { o: 0 });
  const bolt = [[2, 12], [-6, 15], [7, 2], [-9, 21]].map(([x, y], i) => `${i ? 'l' : 'M'}${n((x! / 100) * size)} ${n((y! / 100) * size)}`).join('');
  const thunder = put([sx + (narrow ? 22 : 92), sy - (narrow ? 92 : 112)], `<g ${follow(comes)}><path class="flash" d="${bolt}" ${follow(flash)}/><image href="${weather}" x="${-size / 2}" y="${-size / 4}" width="${size}" height="${size / 2}"/></g>`);

  const signs = [...steps.map(({ called }) => called), 'Standard'].map((called, i) => {
    const { svg, wide, high } = sign(plan.signs[i]!, called, letter, i === 1);
    const stay = stays[i];
    if (!stay) return `<g class="not-taken">${put(plan.signs[i]!, svg)}</g>`;
    const rises = new Track().to(stay[0], 0.18, { y: -4 }, 'out').to(stay[1], 0.4, { y: 0 });
    const lit = Track.spans([stay]);
    const good = new Track({ o: 0, s: 0.3 }).to(stay[1] - 0.3, 0.3, { o: 1, s: 1 }, 'back');
    const r = letter * 0.62;
    return put(plan.signs[i]!, `<g ${follow(rises)}>${svg}<g class="is-lit" ${follow(lit)}>${svg}</g><g transform="translate(${n(wide - 1)} ${n(1 - high)})"><g class="done" ${follow(good)}><circle r="${n(r)}"/><path d="M${n(-r * 0.45)} ${n(r * 0.05)}L${n(-r * 0.1)} ${n(r * 0.4)}L${n(r * 0.48)} ${n(-r * 0.36)}"/></g></g></g>`);
  });
  /** What happens at a step is written under its sign, until the next thing happens there. */
  const said = events.flatMap(({ hook, step, what }, i) => {
    if (!['onRead', 'onWrite', 'onDecision', 'onAttempt', 'onStageRetry'].includes(hook)) return [];
    const nth = steps.findIndex((one) => one.step === step);
    const [x, y] = plan.signs[nth]!;
    const text = hook === 'onRead' ? `reads ${what}` : what;
    const size = narrow ? 11.5 : 13.5;
    const wide = text.length * size * 0.605 + 14;
    const next = events.findIndex((one, k) => k > i && (one.step !== step || ['onRead', 'onWrite', 'onDecision', 'onAttempt', 'onStageRetry'].includes(one.hook)));
    const until = Math.min(at[i]! + 1.7, (at[next] ?? Infinity) - 0.2);
    const pops = new Track({ o: 0, y: -8, s: 0.7 }).to(at[i]!, 0.3, { o: 1, y: 0, s: 1 }, 'back').to(until, 0.18, { o: 0 });
    const kind = what.endsWith('failed') ? 'bad-news' : what.endsWith('worked') || hook === 'onDecision' ? 'good-news' : 'news';
    return [put([Math.min(x, plan.size[0] - wide / 2 - 4), y + letter * 1.05 + size + 5], `<g class="${kind}" ${follow(pops)}><rect x="${n(-wide / 2)}" y="${n(-size * 0.92)}" width="${n(wide)}" height="${n(size * 1.84)}" rx="${n(size * 0.4)}"/><text font-size="${size}" y="${n(size * 0.36)}">${safe(text)}</text></g>`)];
  });

  const bits = tail(plan, times, at, still);
  const chain = `<path class="thread" d="${thread(bits)}"/>${events.map(({ what }, i) => `<g transform="${placed(bits[i]!)}">${bit(plan, what.endsWith('failed') ? 'bad' : what.endsWith('worked') ? 'good' : '')}</g>`).join('')}`;

  return `<path class="route" d="${plan.legs.map((leg) => line(leg)).join('')}"/><path class="route not-taken" d="${line(plan.other)}"/>`
    + `<path class="flown-way" d="${flownWay(plan, times, still)}"/>${signs.join('')}${thunder}${said.join('')}`
    + `<g class="tail">${chain}</g><g class="paper-plane" data-plane="${name}">${drawn(plane(pose(plan, times, still)), inkOf(plan.plane))}</g>`;
}

/** `weather` is the picture of the storm. */
export const skies = (events: readonly Moment[], still: number, weather: string): { readonly wide: Picture; readonly narrow: Picture } => {
  const { end } = moments(events);
  const one = (name: 'wide' | 'narrow') => drawing(EMBER, PLANS[name].size, end, (follow) => draw(PLANS[name], events, follow, still, name, weather));
  return { wide: one('wide'), narrow: one('narrow') };
};
