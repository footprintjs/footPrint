/** The footprints between the parts of a page: they follow the reader down, and turn green on the walk back. */

/** The height of one footprint on a road, in px (signs.css). */
export const STEP = 28;
/** How far somebody has come on a road, in whole steps. `line` is where the reader is in the window; all are heights in px. */
export const walked = (line: number, top: number, height: number): number => Math.floor(Math.min(Math.max(line - top, 0), height) / STEP) * STEP;
/** Slow at both ends. */
const eased = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (2 - 2 * u) ** 2 / 2);

const page = () => document.documentElement;
let looks = false;

export function follow(): void {
  if (looks) return;
  looks = true;
  const roads = [...document.querySelectorAll<HTMLElement>('[data-road]')];
  const was = new Map<HTMLElement, number>();
  const look = () => {
    due = false;
    const line = innerHeight * ('back' in page().dataset ? 0.3 : 0.72);
    const now = roads.map((road) => { const { top, height } = road.getBoundingClientRect(); return walked(line, top, height); });
    roads.forEach((road, i) => {
      if (was.get(road) === now[i]) return;
      was.set(road, now[i]!);
      road.style.setProperty('--walked', `${now[i]}px`);
    });
  };
  let due = false;
  const ask = () => { if (!due) { due = true; requestAnimationFrame(look); } };
  addEventListener('scroll', ask, { passive: true });
  addEventListener('resize', ask);
  look();
}

export function walksBack(): void {
  const link = document.querySelector<HTMLAnchorElement>('[data-walk-back]');
  link?.addEventListener('click', (event) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; // then it is a link to the top, as without scripts
    event.preventDefault();
    const [from, begin] = [scrollY, performance.now()];
    const long = Math.min(6000, 1500 + from / 3);
    const stop = new AbortController();
    page().dataset['back'] = '';
    const end = () => { stop.abort(); setTimeout(() => delete page().dataset['back'], 900); };
    // whoever scrolls, touches or presses a key goes on alone
    for (const own of ['wheel', 'touchstart', 'keydown', 'pointerdown']) addEventListener(own, end, { passive: true, signal: stop.signal });
    const go = (now: number) => {
      if (stop.signal.aborted) return;
      const u = Math.min(1, (now - begin) / long);
      scrollTo({ top: from * (1 - eased(u)), behavior: 'instant' });
      if (u < 1) requestAnimationFrame(go);
      else { end(); document.querySelector<HTMLElement>('.site-title')?.focus({ preventScroll: true }); }
    };
    requestAnimationFrame(go);
  });
}
