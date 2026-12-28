/** Starts the film at the top of the page, and keeps the reader's place when the phone is turned. */
import { keepPlace } from '../film/place.ts';
import { stands } from '../flight/scroll.ts';
import { play } from './play.ts';
import type { Runs } from './runs.ts';
import { open } from './scene/stage.ts';
import { story } from './scene/story.ts';

/** What people read, in the order of the page. The film, the take-off and the flight are lines too, and very long ones. */
const LINES = 'main :is([data-pop-up], [data-takeoff], [data-tape], h1, h2, h3, p, li, dt, dd, table, pre, img)';

export function start(root: HTMLElement): void {
  const stage = root.querySelector<HTMLElement>('.stage');
  const lives = (line: Element) => line.classList.contains('is-live');
  keepPlace(document.querySelector('header')!, document.querySelectorAll(LINES), (line) => (!lives(line) ? null : line === root ? stage : stands(line)));
  if (!lives(root)) return;
  try {
    const runs = JSON.parse(root.querySelector('[data-runs]')!.textContent!) as Runs;
    const canvas = root.querySelector('canvas')!;
    const plot = story(runs);
    const picture = open(canvas, plot, innerWidth <= innerHeight);
    play(root, canvas, plot, picture);
    setTimeout(() => picture.prepare(), 300);
  } catch (error) {
    if (import.meta.env.DEV) console.error(error);
    root.classList.remove('is-live'); // no 3D here: the words are enough
  }
}
