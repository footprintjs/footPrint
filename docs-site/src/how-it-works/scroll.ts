/**
 * Scrolling moves the film. The section is tall and its stage stays put, so how far it has passed is how far the story
 * is. The same way of working as the film on the VizFootprint site.
 */
import { clamp } from '../film/math.ts';

export interface Picture {
  resize(width: number, height: number, density: number): void;
  /** `at` counts in stops; `clock` in seconds, for what moves by itself. */
  draw(at: number, clock: number): void;
}
/** The stop whose card is shown, or -1 between two. */
const cardAt = (at: number) => (Math.abs(at - Math.round(at)) < 0.32 ? Math.round(at) : -1);

export function play(root: HTMLElement, last: number, open: (canvas: HTMLCanvasElement) => Picture) {
  if (!root.classList.contains('is-live')) return; // less motion is asked for: the cards alone, as a list
  const canvas = root.querySelector('canvas')!;
  const stage = root.querySelector<HTMLElement>('.film-stage')!;
  const cards = [...root.querySelectorAll<HTMLElement>('[data-card]')];
  const stops = [...root.querySelectorAll<HTMLButtonElement>('[data-stop]')];
  let picture: Picture;
  try {
    picture = open(canvas);
  } catch {
    root.classList.remove('is-live'); // no 3D here: the cards alone
    return;
  }

  let [long, stick] = [1, 0];
  const measure = () => {
    long = Math.max(1, root.offsetHeight - stage.offsetHeight);
    stick = parseFloat(getComputedStyle(stage).top) || 0;
  };
  const target = () => clamp((stick - root.getBoundingClientRect().top) / long) * last;
  measure();
  let [at, clock, before, frame, seen, shown, near] = [target(), 0, 0, 0, true, -2, -1];

  const draw = () => {
    picture.draw(at, clock);
    root.style.setProperty('--along', String(at / last));
    if (Math.round(at) !== near) {
      near = Math.round(at);
      stops.forEach((stop, i) => (i === near ? stop.setAttribute('aria-current', 'step') : stop.removeAttribute('aria-current')));
    }
    if (cardAt(at) === shown) return;
    shown = cardAt(at);
    cards.forEach((card, i) => card.classList.toggle('on', i === shown));
  };
  const tick = (now: number) => {
    frame = seen ? requestAnimationFrame(tick) : 0;
    const passed = Math.min(0.05, (now - before) / 1000 || 0);
    before = now;
    clock += passed;
    at += (target() - at) * (1 - Math.exp(-passed * 6));
    if (Math.abs(target() - at) < 0.0005) at = target();
    draw();
  };
  const fit = () => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    measure();
    picture.resize(width, height, Math.min(devicePixelRatio, 2));
    draw();
  };
  const goTo = (stop: number) => scrollTo({ top: scrollY + root.getBoundingClientRect().top - stick + (stop / last) * long, behavior: 'smooth' });

  new ResizeObserver(fit).observe(canvas);
  new IntersectionObserver((entries) => {
    seen = entries.at(-1)!.isIntersecting;
    if (seen && !frame) frame = requestAnimationFrame(tick);
  }).observe(root);
  stops.forEach((stop, i) => stop.addEventListener('click', () => goTo(i)));
  fit();
}
