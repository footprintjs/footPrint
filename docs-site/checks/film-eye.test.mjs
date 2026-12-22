/** Asks the camera of the home page film where things are in the window. Nothing is drawn. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { eye } from '../src/flow-first/scene/eye.ts';
import { T, beats } from '../src/flow-first/script.ts';
import { runs } from './film-run.mjs';

const MOMENTS = beats(runs()).map(({ still }) => still);
/** How high in the window that is what the film shows at `t`: 1 is the top, 0 the middle, -1 the bottom. */
function heightOf({ camera, look }, t) {
  const shown = look(t, 0);
  camera.updateMatrixWorld();
  return shown.project(camera).y;
}

test('words above the picture move it down, longer words further, and no words move it out of the window', () => {
  const film = eye();
  for (const [width, height] of [[320, 497], [320, 584], [360, 584], [375, 520], [390, 608], [430, 876], [740, 544], [768, 898], [1024, 1000]]) {
    for (const t of MOMENTS) {
      let last = 1e-6;
      for (let words = 10; words <= height; words += 10) {
        film.resize(width, height, words);
        const now = heightOf(film, t);
        assert.ok(now <= last && now > -1 / 3, `${width}x${height}, words end at ${words}, second ${t}: ${now.toFixed(2)}`);
        last = now;
      }
      assert.ok(last < -0.2 || t > T.rise, `${width}x${height}, second ${t}: it made no room`);
    }
  }
});

test('words beside the picture do not move it', () => {
  const film = eye();
  for (const [width, height] of [[640, 304], [844, 334], [1280, 664], [1440, 844], [1920, 944], [2560, 1000]]) {
    film.resize(width, height, 0);
    for (const t of MOMENTS) assert.ok(Math.abs(heightOf(film, t)) < 0.01, `${width}x${height}, second ${t}`);
  }
});
