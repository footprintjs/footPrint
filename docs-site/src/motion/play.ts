/**
 * Plays the moving pictures of a page. A picture starts when it comes into the window and stops when it leaves. Before
 * that, without scripts, and for readers who asked for less motion, the page shows one still moment of it.
 *
 * A picture has up to 400 things that move, but only a few of them at the same time. So the player only touches what
 * changes just now. An `Element.animate()` for each thing is much slower: the browser then keeps a layer for every one
 * of them, also while it rests, and sorts all these layers again for each frame.
 */
import { moment, type Numbers } from './track.ts';

interface Kept { readonly seconds: number; readonly frames: readonly (readonly Numbers[])[] }

/** A picture plays once this part of it is in the window, or once it fills this part of the window. */
const [PART, WINDOW] = [0.15, 0.4];
/** Whether a picture plays when this much of it is in the window. The three are heights. */
export const plays = (seen: number, whole: number, window: number): boolean => seen > 0 && seen >= Math.min(whole * PART, window * WINDOW);

/** Nobody saw the time before a frame that comes so late, in ms: the page was in the background, or the computer slept. */
const AWAY = 1000;

type Thing = HTMLElement | SVGElement;
/** One property of one thing. It stays as it is from `from` until `until`. */
interface Part { readonly thing: Thing; readonly numbers: Numbers; from: number; until: number }

/** One moving picture. It can show any of its moments. */
export class Player {
  readonly #root: HTMLElement;
  readonly #kept: Kept;
  /** Everything that moves, with the style of the still moment. */
  #things: Map<Thing, string> | undefined;
  #parts: Part[] = [];
  /** Where the picture is, in ms. */
  #at = 0;

  constructor(root: HTMLElement) {
    this.#root = root;
    this.#kept = JSON.parse(root.querySelector('[data-frames]')!.textContent!) as Kept;
  }

  /** Goes on by `ms`, and begins again at the end. */
  on(ms: number): void {
    this.to((this.#at + ms) % (this.#kept.seconds * 1000));
  }

  /** Shows the moment `ms`. */
  to(ms: number): void {
    if (!this.#things) {
      const { frames } = this.#kept;
      this.#things = new Map([...this.#root.querySelectorAll<Thing>('[data-m]')].map((thing) => [thing, thing.style.cssText]));
      this.#parts = [...this.#things.keys()].flatMap((thing) => frames[Number(thing.dataset['m'])]!.map((numbers) => ({ thing, numbers, from: 0, until: 0 })));
    }
    this.#at = ms;
    for (const part of this.#parts) {
      if (ms >= part.from && ms < part.until) continue;
      const { property, value, from, until } = moment(part.numbers, ms);
      part.thing.style[property] = value;
      // As in `Track.style()`. Words of the page are not hidden, or a screen reader would leave them out.
      if (property === 'opacity' && 'ownerSVGElement' in part.thing) part.thing.style.visibility = value === '0' ? 'hidden' : '';
      [part.from, part.until] = [from, until];
    }
  }

  /** Back to the still moment. */
  stop(): void {
    for (const [thing, still] of this.#things ?? []) thing.style.cssText = still;
    [this.#things, this.#parts, this.#at] = [undefined, [], 0];
  }
}

export function playPictures(): void {
  const buttons = document.querySelectorAll<HTMLButtonElement>('[data-play-pictures]');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let moves = !calm.matches;
  /** The visitor has pressed Pause. Then only the visitor starts the pictures again. */
  let paused = false;
  const players = new Map([...document.querySelectorAll<HTMLElement>('[data-picture]')].map((root) => [root, new Player(root)]));
  const inWindow = new Set<Player>();

  /** One clock for all pictures. It only goes while something plays. */
  let [goes, last] = [false, 0];
  const tick = (now: number) => {
    const passed = last && now - last;
    for (const player of inWindow) player.on(passed > AWAY ? 0 : passed);
    last = now;
    goes = false;
    go();
  };
  const go = () => {
    if (goes) return;
    goes = moves && inWindow.size > 0;
    if (goes) requestAnimationFrame(tick);
    else last = 0;
  };

  const say = () => {
    for (const button of buttons) {
      button.hidden = false;
      button.dataset['state'] = moves ? 'playing' : 'paused';
      button.lastElementChild!.textContent = moves ? 'Pause the pictures' : 'Play the pictures';
    }
  };
  const window = new IntersectionObserver((entries) => {
    for (const { target, intersectionRect: seen, boundingClientRect: whole, rootBounds } of entries) {
      const player = players.get(target as HTMLElement)!;
      const on = plays(seen.height, whole.height, rootBounds?.height ?? Infinity);
      target.toggleAttribute('data-plays', on);
      if (on) inWindow.add(player);
      else {
        inWindow.delete(player);
        player.stop();
      }
    }
    go();
  }, { threshold: Array.from({ length: PART * 100 + 1 }, (_, i) => i / 100) });
  // what is further away than half a window; `code.css` has a rule for it
  const near = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) target.toggleAttribute('data-far', !isIntersecting);
  }, { rootMargin: '50% 0px' });
  for (const [root, player] of players) {
    window.observe(root);
    near.observe(root);
    // for a look at one moment, in seconds
    root.addEventListener('picture:to', (event) => {
      inWindow.delete(player);
      player.to((event as CustomEvent<number>).detail * 1000);
    });
  }
  const set = (on: boolean) => {
    moves = on;
    go();
    say();
  };
  for (const button of buttons) button.addEventListener('click', () => {
    paused = moves;
    set(!moves);
  });
  calm.addEventListener('change', () => set(!calm.matches && !paused));
  say();
}
