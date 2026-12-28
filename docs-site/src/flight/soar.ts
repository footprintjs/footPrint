/**
 * Lets the sheet take off while somebody scrolls. Without it the words, a plane and the notes in their order stand on
 * the page. It says what is to be seen, and one of two hands shows it: as a drawing (flat.ts), or as real paper (real.ts).
 */
import { clamp } from '../film/math.ts';
import { near } from '../real/near.ts';
import { flat } from './flat.ts';
import type { Pose } from './fold.ts';
import type { Note } from './prints.ts';
import { cloudAt, costsAt, END, HOLD, layout, noteAt, onGround, paperAt, saysAt, type Layout, type Shown, type Stage } from './takeoff.ts';

export interface Now { readonly size: Stage; readonly plan: Layout; readonly t: number; readonly paper: Pose; readonly notes: readonly Shown[]; /** How far down the window the paper of the page still reaches. */ readonly cover: number }
export type Show = (now: Now) => void;

export function soar(root: HTMLElement): void {
  if (!root.classList.contains('is-live')) return; // less motion is asked for
  const one = <E extends Element>(name: string) => root.querySelector<E>(name)!;
  const [stage, world, paper, cloud] = [one<HTMLElement>('.stage'), one<HTMLElement>('.world'), one<HTMLElement>('.cover'), one<HTMLElement>('.through')];
  const says = [...root.querySelectorAll<HTMLElement>('[data-say]')];
  const list = one<HTMLElement>('.loose');
  list.setAttribute('aria-hidden', 'true'); // its notes come and go in the picture. The next section has the whole list
  const [watch, memory] = [one<HTMLElement>('.watch'), one<HTMLElement>('.memory')];
  const [hand, chips] = [watch.querySelector<HTMLElement>('i')!, [...memory.querySelectorAll('i')]];
  const drawing = flat(root);
  let now: Show = drawing;
  let [size, plan] = [undefined as Stage | undefined, undefined as Layout | undefined];
  let [t, before, frame, seen, part, fixed] = [NaN, 0, 0, false, -2, undefined as number | undefined];

  const show = () => {
    if (!size || !plan || Number.isNaN(t)) return;
    const [window, sheet] = [stage.getBoundingClientRect(), paper.getBoundingClientRect()];
    const cover = sheet.bottom - window.top;
    now({ size, plan, t, cover, paper: paperAt(size, plan, t), notes: Array.from({ length: size.notes }, (_, i) => noteAt(size!, plan!, i, t)) });
    world.classList.toggle('grounded', onGround(t));
    const { o, passes } = cloudAt(t);
    cloud.style.visibility = o ? 'visible' : 'hidden';
    if (o) { cloud.style.opacity = o.toFixed(3); cloud.style.transform = `translateY(${(-passes * 34).toFixed(2)}%)`; }
    world.style.setProperty('--past', t.toFixed(3));
    const costs = costsAt(size, t);
    for (const each of [watch, memory]) { each.style.opacity = costs.o.toFixed(2); each.style.visibility = costs.o ? 'visible' : 'hidden'; }
    hand.style.rotate = `${(costs.round * 346).toFixed(1)}deg`;
    chips.forEach((chip, i) => chip.classList.toggle('on', i < costs.holds));
    const says_ = saysAt(t);
    if (says_ !== part) says.forEach((words, i) => words.classList.toggle('on', i === says_));
    part = says_;
  };
  const wants = () => {
    const { top, height } = root.getBoundingClientRect();
    return clamp((parseFloat(getComputedStyle(stage).top) - top) / (height - stage.offsetHeight)) * (HOLD + END) - HOLD;
  };
  const tick = (time: number) => {
    const passed = Math.min(0.05, (time - before) / 1000 || 0);
    before = time;
    const want = fixed ?? wants();
    t = Number.isNaN(t) || Math.abs(want - t) > 2.4 || Math.abs(want - t) < 0.0006 ? want : t + (want - t) * (1 - Math.exp(-passed * 8.5));
    show();
    frame = seen && t !== want ? requestAnimationFrame(tick) : 0;
  };
  const wake = () => {
    if (frame || !seen) return;
    before = performance.now();
    frame = requestAnimationFrame(tick);
  };
  const measure = () => {
    const [wide, high] = [list.clientWidth, list.clientHeight];
    if (!wide || !high) return;
    const beside = getComputedStyle(root).getPropertyValue('--beside').trim() === '1';
    const words = says.slice(1).flatMap((block) => [...block.children].map((line) => { const text = document.createRange(); text.selectNodeContents(line); return text.getBoundingClientRect().right; }));
    size = { wide, high, beside, side: Math.max(...words) - stage.getBoundingClientRect().left, top: Math.max(...says.slice(1).map((block) => block.offsetTop + block.offsetHeight)), notes: list.children.length };
    plan = layout(size);
    stage.style.setProperty('--cell-wide', `${plan.cell.wide.toFixed(1)}px`);
    stage.style.setProperty('--cell-high', `${plan.cell.high.toFixed(1)}px`);
    [watch, memory].forEach((each, i) => { const [x, y, w] = plan!.costs[i]!; Object.assign(each.style, { left: `${x.toFixed(1)}px`, top: `${y.toFixed(1)}px`, width: `${w.toFixed(1)}px` }); });
    show();
    wake();
  };
  root.dataset['ready'] = '';
  const sizes = new ResizeObserver(measure);
  for (const each of [stage, ...says]) sizes.observe(each);
  new IntersectionObserver((entries) => { seen = entries.at(-1)!.isIntersecting; wake(); }, { rootMargin: '30% 0px' }).observe(stage);
  const canvas = one<HTMLCanvasElement>('canvas');
  near(root, canvas, async () => {
    const notes: Note[] = [...list.children].map((note) => ({ step: note.querySelector('b')!.textContent!, text: note.querySelector('span')!.textContent!, bad: note.classList.contains('bad') }));
    return (await import('./real.ts')).real(canvas, notes);
  }, (real) => { now = real ?? drawing; show(); });
  addEventListener('scroll', wake, { passive: true });
  // for a look at one moment, in seconds
  root.addEventListener('picture:to', (event) => { fixed = t = (event as CustomEvent<number>).detail; show(); });
}
