/**
 * Plays the moving pictures of a page. A picture starts when it comes into the window and stops when it leaves. Before
 * that, without scripts, and for readers who asked for less motion, the page shows one still moment of it.
 */
import { keyframes, type Numbers } from './track.ts';

interface Kept { readonly seconds: number; readonly frames: readonly (readonly Numbers[])[] }

/** A picture plays once this part of it is in the window, or once it fills this part of the window. */
const [PART, WINDOW] = [0.15, 0.4];
/** Whether a picture plays when this much of it is in the window. The three are heights. */
export const plays = (seen: number, whole: number, window: number): boolean => seen > 0 && seen >= Math.min(whole * PART, window * WINDOW);

class Player {
  readonly root: HTMLElement;
  #running: Animation[] = [];
  readonly #kept: Kept;

  constructor(root: HTMLElement) {
    this.root = root;
    this.#kept = JSON.parse(root.querySelector('[data-frames]')!.textContent!) as Kept;
    // for a look at one moment, in seconds
    root.addEventListener('picture:to', (event) => {
      this.start(false);
      for (const one of this.#running) one.currentTime = (event as CustomEvent<number>).detail * 1000;
    });
  }

  start(moves: boolean): void {
    if (!this.#running.length) {
      const { seconds, frames } = this.#kept;
      for (const thing of this.root.querySelectorAll('[data-m]')) {
        for (const one of frames[Number(thing.getAttribute('data-m'))]!) this.#running.push(thing.animate(keyframes(one, seconds) as PropertyIndexedKeyframes, { duration: seconds * 1000, iterations: Infinity }));
      }
      for (const one of this.#running) one.startTime = document.timeline.currentTime;
    }
    for (const one of this.#running) moves ? one.play() : one.pause();
  }

  stop(): void {
    for (const one of this.#running) one.cancel();
    this.#running = [];
  }
}

export function playPictures(): void {
  const buttons = document.querySelectorAll<HTMLButtonElement>('[data-play-pictures]');
  let moves = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const players = new Map([...document.querySelectorAll<HTMLElement>('[data-picture]')].map((root) => [root, new Player(root)]));
  const inWindow = new Set<Player>();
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
      if (plays(seen.height, whole.height, rootBounds?.height ?? Infinity)) {
        inWindow.add(player);
        if (moves) player.start(true);
      } else {
        inWindow.delete(player);
        player.stop();
      }
    }
  }, { threshold: Array.from({ length: PART * 100 + 1 }, (_, i) => i / 100) });
  for (const root of players.keys()) window.observe(root);
  for (const button of buttons) button.addEventListener('click', () => {
    moves = !moves;
    for (const player of inWindow) player.start(moves);
    say();
  });
  say();
}
