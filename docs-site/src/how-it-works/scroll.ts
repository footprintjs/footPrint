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
/** For how many seconds the picture moves by itself when nobody scrolls. */
const AWAKE = 8;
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
  // what moves by itself comes to rest a while after the last scroll, and then nothing is drawn
  let [at, clock, before, frame, seen, shown, near, rests] = [target(), 0, 0, 0, true, -2, -1, 0];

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
    const passed = Math.min(0.05, (now - before) / 1000 || 0);
    before = now;
    if (at !== target()) rests = 0;
    rests += passed;
    clock += passed * clamp(AWAKE - rests);
    at += (target() - at) * (1 - Math.exp(-passed * 6));
    if (Math.abs(target() - at) < 0.0005) at = target();
    draw();
    frame = seen && rests < AWAKE ? requestAnimationFrame(tick) : 0;
  };
  const wake = () => {
    rests = 0;
    if (seen && !frame) frame = requestAnimationFrame(tick);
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
    wake();
  }).observe(root);
  addEventListener('scroll', wake, { passive: true });
  // a film at rest is drawn again when what it shows has changed: its letters, its theme, or the browser threw it away
  document.fonts.addEventListener('loadingdone', wake);
  new MutationObserver(wake).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  canvas.addEventListener('webglcontextrestored', wake);
  stops.forEach((stop, i) => stop.addEventListener('click', () => goTo(i)));
  fit();
}
