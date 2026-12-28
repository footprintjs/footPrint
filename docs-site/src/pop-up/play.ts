/** Plays the film while somebody scrolls. The page works without it: then the words of the film stand there. */
import { clamp } from '../film/math.ts';
import type { Room } from './scene/eye.ts';
import type { Picture } from './scene/stage.ts';
import { css, type Light } from './worlds.ts';

/** What the player has to know about the film. Its parts are the cards in the page, one after the other. */
export interface Script {
  readonly end: number;
  /** Where the page goes to when somebody chooses a part. */
  readonly stops: readonly number[];
  /** Which part a moment belongs to, and whether its words are there. */
  readonly partOf: (t: number) => { readonly no: number; readonly says: boolean };
  readonly light: (t: number) => Light;
}

/** After how long without a visitor's hand everything comes to rest, in seconds. */
const RESTS = 40;

export function play(root: HTMLElement, canvas: HTMLCanvasElement, { end, stops: marks, partOf, light }: Script, picture: Picture): void {
  const one = <E extends Element>(name: string) => root.querySelector<E>(name)!;
  const [stage, rail, pause] = [one<HTMLElement>('.stage'), one<HTMLElement>('.parts'), one<HTMLButtonElement>('.push')];
  const cards = [...root.querySelectorAll<HTMLElement>('[data-say]')];
  const stops = [...root.querySelectorAll<HTMLAnchorElement>('[data-stop]')];

  let [t, clock, before, frame, quiet, seen] = [-1, 0, 0, 0, 0, false];
  const [lean, mouse]: [[number, number], [number, number]] = [[0, 0], [0, 0]];
  let fixed: number | undefined; // for a look at one moment
  let paused = false; // what moves by itself stands still then. The story still goes with the page
  /** As long as the film lies lower than it will stand, its rail is that much higher: what moves by itself can be stopped from the first moment. */
  let lies = '';
  const low = (past: number) => { const now = `${Math.max(0, Math.round(-past))}px`; if (now !== lies) stage.style.setProperty('--low', (lies = now)); };
  /** How far the page is scrolled through the film, in parts of the story. Its road is there once the film stands still in the window. */
  const wants = () => {
    const { top, height } = root.getBoundingClientRect();
    const past = parseFloat(getComputedStyle(stage).top) - top;
    low(past);
    return clamp(past / (height - stage.offsetHeight)) * end;
  };
  /** Who asks for less motion sees one picture for each part, and does not fly from one to the next. */
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const nearest = (at: number) => marks.reduce((best, stop) => (Math.abs(stop - at) < Math.abs(best - at) ? stop : best));
  let [part, mark] = [-1, -1]; // whose words are there, and at which mark we are
  /** What passes behind the words is dimmed there: as much as these words need. */
  const dim = () => { const card = cards[part]; if (card) stage.style.setProperty('--words', `${card.offsetTop + card.offsetHeight}px`); };
  const show = () => {
    picture.draw(t, clock, lean);
    const { behind, dark } = light(t);
    stage.style.setProperty('--sky', css(behind));
    root.classList.toggle('by-day', dark);
    const { no, says } = partOf(t);
    if (no !== mark) stops.forEach((stop, i) => { stop.classList.toggle('past', i <= no); if (i === no) stop.setAttribute('aria-current', 'step'); else stop.removeAttribute('aria-current'); });
    mark = no;
    const now = says ? no : -1;
    if (now === part) return;
    part = now;
    cards.forEach((card, i) => card.classList.toggle('on', i === now));
    root.dataset['part'] = String(now);
    dim();
  };
  const tick = (now: number) => {
    const passed = Math.min(0.05, (now - before) / 1000 || 0);
    before = now;
    const far = wants();
    const want = fixed ?? (calm.matches ? nearest(far) : far);
    if (calm.matches && t >= 0 && want !== t) canvas.animate({ opacity: [0, 1] }, 350);
    if (t < 0 || calm.matches || Math.abs(want - t) > 2.2) t = want; // or somebody jumped
    const moves = Math.abs(want - t) > 0.0004;
    t = moves ? t + (want - t) * (1 - Math.exp(-passed * 8.5)) : want;
    quiet = moves ? 0 : quiet + passed;
    if (!calm.matches && !paused) clock += passed;
    for (const i of [0, 1] as const) lean[i] += (mouse[i] - lean[i]) * (1 - Math.exp(-passed * 4));
    show();
    frame = seen && !document.hidden && (moves || quiet < (calm.matches || paused ? 0 : RESTS)) && fixed === undefined ? requestAnimationFrame(tick) : 0;
  };
  function wake() {
    quiet = 0;
    if (!frame && seen && !document.hidden) { before = performance.now(); frame = requestAnimationFrame(tick); }
  }

  /** The part of the stage that the words leave free. The style sheet says on which side they stand. */
  const free = (card: HTMLElement): Room => {
    const [width, height] = [stage.clientWidth, stage.clientHeight];
    const beside = getComputedStyle(root).getPropertyValue('--beside').trim() === '1';
    if (beside) { const x = card.offsetLeft + card.offsetWidth; return { x: x + 12, y: 14, wide: width - x - 36, tall: rail.offsetTop + rail.offsetHeight - 14 }; }
    const y = card.offsetTop + card.offsetHeight;
    return { x: 6, y: y + 6, wide: width - 12, tall: Math.max(180, rail.offsetTop - y - 12) };
  };
  const measure = () => {
    const [width, height] = [stage.clientWidth, stage.clientHeight];
    if (!width || !height) return;
    const later = cards.slice(1, -1).map(free);
    const least = later.reduce((a, b) => (b.wide * b.tall < a.wide * a.tall ? b : a));
    picture.resize(width, height, Math.min(devicePixelRatio, innerWidth <= innerHeight ? 2 : 1.75), [free(cards[0]!), least, free(cards.at(-1)!)]);
    dim();
    if (t >= 0) show();
    wake();
  };
  const sizes = new ResizeObserver(measure);
  for (const each of [stage, ...cards]) sizes.observe(each);
  new IntersectionObserver((all) => { seen = all.at(-1)!.isIntersecting; wake(); }, { rootMargin: '30% 0px' }).observe(stage);
  for (const [on, name] of [[window, 'scroll'], [document, 'visibilitychange'], [canvas, 'webglcontextrestored']] as const) on.addEventListener(name, wake, { passive: true });
  document.fonts.addEventListener('loadingdone', wake); // the signs are written again
  if (matchMedia('(hover: hover)').matches && !calm.matches) root.addEventListener('pointermove', ({ clientX, clientY }) => { if (paused) return; mouse[0] = (clientX / innerWidth) * 2 - 1; mouse[1] = (clientY / innerHeight) * 2 - 1; wake(); }, { passive: true });
  pause.addEventListener('click', () => { paused = !paused; pause.setAttribute('aria-pressed', String(paused)); pause.title = paused ? 'Let it move again' : pause.getAttribute('aria-label')!; wake(); });
  stops.forEach((stop, i) => stop.addEventListener('click', (event) => {
    event.preventDefault();
    const { top, height } = root.getBoundingClientRect();
    scrollTo({ top: scrollY + top - parseFloat(getComputedStyle(stage).top) + ((height - stage.offsetHeight) * marks[i]!) / end });
  }));
  root.addEventListener('film:to', (event) => { const { detail } = event as CustomEvent<number | undefined>; fixed = detail; if (detail !== undefined) { t = detail; clock = 5 + detail * 2.4; } frame = 0; show(); wake(); });
  root.dataset['ready'] = '';
}
