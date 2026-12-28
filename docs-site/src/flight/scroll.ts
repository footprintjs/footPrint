/**
 * Scrolling flies the plane that the recorders are in. In a wide window all four stand side by side and the whole
 * picture stands still. In a narrow one the sky stays there, and one recorder after the other comes up under it.
 */
import { clamp } from '../film/math.ts';
import { Player } from '../motion/play.ts';
import { near } from '../real/near.ts';
import type { Glider } from './glider.ts';
import { momentAt, notches, type Notch, type Run } from './notches.ts';
import { painter } from './paint.ts';
import { placed, tail, thread } from './tail.ts';
import { flownWay, inkOf, PLANS, pose, type Times } from './way.ts';

/** What the page says about the run: also from which event on each recorder has the place, when they come one after the other. */
export interface Tape extends Run { readonly turns: readonly number[]; readonly times: Times; readonly drops: readonly number[] }

/** Of the time that a recorder has the place, the part in which something happens. */
const [FROM, TO] = [0.03, 0.88];
/** Who jumps further than this many windows does not see all that lies between. */
const JUMP = 1.5;

/** The newest line can always be seen: when there is no more room, the first ones go out at the top. */
function screen(box: HTMLElement): (again?: boolean) => void {
  const [sheet, lines] = [box.firstElementChild as HTMLElement, [...box.querySelectorAll<HTMLElement>('p')]];
  let last = -2;
  return (again = false) => {
    const now = lines.findLastIndex((line) => Number(line.style.opacity) > 0.5);
    if (now === last && !again) return;
    last = now;
    const line = lines[now];
    const out = Math.max(0, line ? line.offsetTop + line.offsetHeight - box.clientHeight : 0);
    sheet.style.translate = `0 ${-out}px`;
    box.toggleAttribute('data-rolled', out > 0);
  };
}

/** What stands still in the window until the section is over: the stage of the take-off, the whole panel of the flight, or the last one of its recorders. */
export const stands = (root: Element): HTMLElement | undefined =>
  [...root.querySelectorAll<HTMLElement>('.stage, .flight, .dials article:nth-child(3)')].findLast((one) => getComputedStyle(one).position === 'sticky');

export function byScroll(root: HTMLElement): void {
  if (!root.classList.contains('is-live')) return; // less motion is asked for: the page shows one moment
  const one = (name: string) => root.querySelector<HTMLElement>(name)!;
  const [panel, dials] = [one('.flight'), one('.dials')];
  const run = JSON.parse(root.dataset['tape']!) as Tape;
  const cards = [...dials.querySelectorAll('article')];
  const screens = [...root.querySelectorAll<HTMLElement>('.wrote')].map(screen);
  const player = new Player(root);
  /** Only the plane that can be seen flies. */
  const planes = [...root.querySelectorAll<SVGElement>('[data-plane]')].map((group) => {
    const plan = PLANS[group.dataset['plane'] as keyof typeof PLANS];
    const sky = group.ownerSVGElement!;
    const [paint, trail, line, bits] = [painter(group), sky.querySelector('.flown-way')!, sky.querySelector('.thread')!, [...sky.querySelectorAll('.tail g')]];
    const fly = (t: number) => {
      paint(pose(plan, run.times, t), inkOf(plan.plane));
      trail.setAttribute('d', flownWay(plan, run.times, t));
      const chain = tail(plan, run.times, run.drops, t);
      line.setAttribute('d', thread(chain));
      chain.forEach((one, i) => bits[i]!.setAttribute('transform', placed(one)));
    };
    return { stage: group.closest<HTMLElement>('.view')!, plan, sky, fly };
  });
  let paper: Glider | undefined;
  const fly = (t: number) => {
    const one = planes.find(({ stage }) => stage.offsetWidth);
    if (!one) return;
    one.fly(t);
    paper?.(pose(one.plan, run.times, t), one.sky);
  };

  /** What goes by, from where it stands still, and which moment belongs to each place. */
  let [passes, stick, all] = [root, 0, [] as Notch[]];
  let [at, before, frame, seen, fixed] = [-1, 0, 0, false, false];
  const measure = () => {
    const css = (of: Element, name: string) => parseFloat(getComputedStyle(of).getPropertyValue(name)) || 0;
    if (css(root, '--one-by-one')) {
      const line = [...cards].sort((a, b) => css(a, 'order') - css(b, 'order'));
      const room = dials.clientHeight - css(dials, 'padding-top') - css(dials, 'padding-bottom');
      let comes = 0;
      const stretches = line.map((card, i) => {
        // a card has the place until the next one lies on it, and the last one until there is no more room
        const [next, high] = [line[i + 1], card.offsetHeight];
        const stays = next ? css(next, 'margin-top') : room - comes - high;
        const stretch = { first: run.turns[i]!, from: comes + stays * FROM, to: comes + stays * TO };
        comes += high + stays;
        return stretch;
      });
      [passes, stick, all] = [dials, css(line[0]!, 'top') - css(dials, 'padding-top'), notches(run, stretches, room - line.at(-1)!.offsetHeight)];
    } else {
      const long = root.offsetHeight - panel.offsetHeight;
      [passes, stick, all] = [root, css(panel, 'top'), notches(run, [{ first: 0, from: long * 0.02, to: long * 0.94 }], long)];
    }
    for (const one of screens) one(true);
  };
  let last = 0;
  const show = (t = last) => {
    last = t;
    player.to(t * 1000);
    fly(t);
    for (const one of screens) one();
  };
  const tick = (now: number) => {
    const passed = Math.min(0.05, (now - before) / 1000 || 0);
    before = now;
    const want = clamp(stick - passes.getBoundingClientRect().top, 0, all.at(-1)![0]);
    at = at < 0 || Math.abs(want - at) > innerHeight * JUMP || Math.abs(want - at) < 0.3 ? want : at + (want - at) * (1 - Math.exp(-passed * 9));
    show(momentAt(all, at));
    frame = seen && at !== want ? requestAnimationFrame(tick) : 0;
  };
  const wake = () => {
    if (frame || !seen || fixed) return;
    before = performance.now();
    frame = requestAnimationFrame(tick);
  };

  new ResizeObserver(() => { measure(); wake(); }).observe(root);
  addEventListener('resize', () => { measure(); wake(); });
  document.fonts.addEventListener('loadingdone', () => { for (const one of screens) one(true); });
  new IntersectionObserver((entries) => {
    seen = entries.at(-1)!.isIntersecting;
    root.toggleAttribute('data-plays', seen);
    wake();
  }, { rootMargin: '20% 0px' }).observe(root);
  addEventListener('scroll', wake, { passive: true });
  // for a look at one moment, in seconds
  root.addEventListener('picture:to', (event) => {
    fixed = true;
    show((event as CustomEvent<number>).detail);
  });
  measure();
  const canvas = root.querySelector('canvas')!;
  near(root, canvas, async () => (await import('./glider.ts')).glider(canvas), (real) => { paper = real; show(); });
}
