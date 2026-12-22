/** The home page film in 3D: the camera, the light, and the parts that play in it. */
import { AmbientLight, DirectionalLight, Group, HemisphereLight, LineSegments, MathUtils, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer, type BufferGeometry, type LineBasicMaterial } from 'three';
import { put, wear } from '../../film/look.ts';
import { lerp, through, win } from '../../film/math.ts';
import { paper } from '../../film/paper.ts';
import { OLD } from '../plan.ts';
import type { Film } from '../play.ts';
import { T, type Runs } from '../script.ts';
import { world } from '../worlds.ts';
import { helper, mind } from './bot.ts';
import { guesses, sheets, strips } from './code.ts';
import { flow } from './flow.ts';
import { people } from './people.ts';
import { piles } from './pile.ts';
import { sky } from './sky.ts';
import { tangle } from './tangle.ts';
import { shine, type Act } from './stage.ts';
import { talk } from './talk.ts';
import { walker } from './walk.ts';

/** All that plays on the table. It needs no screen, so a test can play it. */
export function parts(to: Scene, runs: Runs): Act {
  const table = put(to, new Group());
  const there = put(table, new Group(), [OLD, 0, 0]); // the old way counts from here
  const [dot, cross] = [shine(false), shine(true)];
  const acts: readonly Act[] = [tangle(there), flow(table, runs), walker(to, dot, runs), sheets(there), strips(there), guesses(there), mind(there), piles(table, there), people(table), talk(table, runs), helper(table), sky(to, dot, cross)];
  return (t, clock) => {
    for (const act of acts) act(t, clock);
  };
}

export function flowFirst(canvas: HTMLCanvasElement, runs: Runs): Film {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene();
  const eye = new PerspectiveCamera(30, 1, 0.5, 400);
  const sun = new DirectionalLight('#fff4e0', 2.3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.normalBias = 0.05;
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 20, bottom: -20, near: 1, far: 80 });
  const front = new DirectionalLight('#ffffff', 0.85); // so that faces and boards are not in their own shadow
  scene.add(sun, sun.target, front, front.target, new HemisphereLight('#dfe6ff', '#5b4a8a', 1.3), new AmbientLight('#ffffff', 0.45));
  wear(false); // its words are always light and its sky dark, whatever the theme of the site
  const play = parts(scene, runs);
  const ground = put(scene, new Group());
  paper(ground, 0)(false);
  const lines = (ground.children[0] as LineSegments<BufferGeometry, LineBasicMaterial>).material;
  let [wide, high, onTop, lower] = [1, 1, false, 0];
  const [at, to] = [new Vector3(), new Vector3()];

  return {
    resize(width, height, density, words) {
      renderer.setPixelRatio(density);
      renderer.setSize(width, height, false);
      [wide, high, onTop] = [width, height, words > 0];
      const aspect = width / height;
      // the chart is wide, so a window that is less wide sees more of the height
      eye.fov = onTop ? lerp(46, 35, win(0.55, 0.95, aspect)) : MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(15)) * Math.max(1, 1.65 / aspect)));
      lower = onTop ? Math.max(0, words + 10 - height * 0.34) : 0; // its highest things are a third of the way down
    },
    draw(t, clock) {
      const keys = onTop ? PHONE : EYE;
      const [x, y, z, tx, ty, tz] = [1, 2, 3, 4, 5, 6].map((which) => through(keys, t, which)) as [number, number, number, number, number, number];
      const aside = 4.5 * win(1.7, 2.5, wide / high); // a very wide window has room to keep the picture clear of the words
      at.set(x - aside + Math.sin(clock * 0.22) * 0.35, y + Math.sin(clock * 0.31) * 0.2, z);
      to.set(tx - aside, ty, tz);
      eye.position.copy(at);
      eye.lookAt(to);
      eye.setViewOffset(wide, high, 0, -lower * (1 - win(T.rise, T.rise + 1.4, t)), wide, high); // below the words, until it looks up
      sun.position.set(tx - 11, 28, tz > 4 ? 4 : -5);
      sun.target.position.set(tx, 0, tz > 4 ? 9 : 0);
      front.position.set(tx + 6, 14, 40);
      front.target.position.set(tx, 0, 0);
      ground.position.x = Math.round(tx / 4.2) * 4.2; // the paper goes on under wherever the eye is
      const { grid, order } = world(t);
      lines.color.setRGB(grid[0] / 255, grid[1] / 255, grid[2] / 255, 'srgb');
      lines.opacity = order;
      play(t, clock);
      renderer.render(scene, eye);
    },
  };
}

/** When, where the eye is, and what it looks at. The words stand in the top left corner, and at the end in the middle of the left side. */
type Key = readonly [when: number, x: number, y: number, z: number, atX: number, atY: number, atZ: number];
const above = (when: number, x: number, y: number, z: number, atZ: number): Key => [when, x, y, z, x, 0, atZ];
const EYE: readonly Key[] = [
  [0, 12.3, 19.2, 27.6, 12.3, 0, -5.6], [T.done + 0.8, 12.3, 19.6, 27, 12.3, 0, -5.6],
  above(T.read + 0.4, 12.4, 24.2, 21.6, -4.5), above(T.asks, 12.5, 23.8, 21.3, -4.5), above(T.snap, 12.4, 24.2, 21.6, -4.5), above(T.tidy + 0.4, 12.2, 24.2, 21.6, -4.3), above(T.draw + 0.9, 12.2, 24.2, 21.6, -4.3),
  [T.first + 0.2, 12.3, 19.2, 27.6, 12.3, 0, -5.6], [T.fill - 0.4, 12.3, 19.6, 27, 12.3, 0, -5.6],
  above(T.fill + 0.6, 10.6, 22.4, 19.6, -3.9), above(T.built, 11, 22.4, 19.6, -3.9),
  above(T.walk + 0.1, 0.8, 16.5, 15.5, -1.9), above(T.walk + 0.9, 2.2, 16.5, 15.5, -1.9), above(T.stood, 19.4, 17.5, 16.5, -2.2), above(T.call - 0.4, 19.4, 17.5, 16.5, -2.2),
  above(T.call + 0.7, 12.8, 26.4, 24, -4.4), above(T.words - 0.2, 12.7, 26.2, 23.6, -4.4),
  above(T.open + 0.4, 8.4, 15.9, 15.2, -2.1), above(T.rerun, 8.4, 15.9, 15.2, -2.1), above(T.rerun + 0.7, 4.4, 16.5, 15.5, -2.2), above(T.redone, 19, 17.5, 16.5, -2.4), above(T.piles - 0.6, 19, 17.5, 16.5, -2.4),
  [T.piles + 0.3, 10.8, 9, 28.4, 10.8, 2.3, 7.5], [T.rise, 10.8, 8.6, 27.2, 10.8, 2.3, 7.5],
  [T.rise + 1.4, 8, 10, 34, 5, 12, -20], [T.stars, 8, 9, 38, 3, 47, -62], [T.end, 8, 10, 40, 2, 49, -62],
];
const PHONE: readonly Key[] = [
  [0, 20.6, 14, 26, 20.4, 5.5, 0], [T.nod, 20.1, 14.4, 26.4, 19.9, 5.5, 0], above(T.write + 1, 9.4, 33, 27.6, -6), above(T.done, 9.4, 33, 27.6, -6), above(T.done + 0.7, 20, 24, 20, -6.4), above(T.read + 0.9, 20, 24, 20, -5.4),
  above(T.read + 1.7, 12, 41, 35, -6.4), above(T.asks - 0.2, 12, 40.5, 34.6, -6.4), above(T.asks + 0.6, 20.4, 24, 20, -5), above(T.dig + 0.8, 20.4, 24, 20, -5),
  above(T.dig + 1.5, 8.3, 41, 35, -6.4), above(T.snap - 2.1, 8.3, 40.5, 34.6, -6.4), above(T.snap - 1.2, 20.4, 24, 20, -5), above(T.turn, 20.4, 24, 20, -5), above(T.tidy + 0.2, 10.6, 37, 31.6, -6), above(T.first - 0.6, 10.6, 37, 31.6, -6), [T.first + 0.4, 1, 16, 20, 13, 2, -3], [T.first + 1.1, 1.6, 16, 20, 13.4, 2, -3], [T.first + 1.9, 20.4, 15, 26.4, 20, 4, 0], [T.fill - 0.3, 20.2, 15, 26.4, 19.8, 4, 0],
  above(T.fill + 0.5, 2, 24, 19.5, -4.6), above(T.fill + 1.3, 16, 24, 19.5, -4.6), above(T.drop, 1.5, 22, 18, -4.4), above(T.reset, 12, 22, 18, -4.4), above(T.more, 14, 22, 18, -4.4), above(T.built - 0.2, 19, 22, 18, -4.4),
  above(T.walk + 0.1, -0.4, 17.5, 15, -3.4), above(T.walk + 0.8, 1, 17.5, 15, -3.4), above(T.stood, 22.4, 19, 16.5, -3.6), above(T.call - 0.4, 22.4, 19, 16.5, -3.6),
  above(T.call + 0.7, 17.6, 22, 18.7, -4.4), above(T.trace, 17.6, 22, 18.7, -4.4), above(T.found, 5, 22, 18.7, -4.4), above(T.found + 0.8, 11.6, 21, 17.4, -4.6), above(T.words - 0.2, 11.6, 21, 17.4, -4.6),
  above(T.open + 0.4, 5.6, 22, 19, -4.2), above(T.tell, 5.6, 22, 19, -4.2), above(T.tell + 0.6, 9, 22, 19, -4.2), above(T.rule - 0.4, 9, 22, 19, -4.2), above(T.rule, 12, 22, 19, -4.2), above(T.fix - 0.4, 12, 22, 19, -4.2), above(T.fix, 7.4, 22, 19, -4.2), above(T.rerun, 7.4, 22, 19, -4.2), above(T.rerun + 0.6, 4, 18, 15.5, -3.4), above(T.redone, 22.4, 19, 16.5, -3.6), above(T.piles - 0.6, 22.4, 19, 16.5, -3.6),
  [T.piles + 0.3, 12, 18, 41, 12, 4.6, 7.5], [T.rise, 12, 17.6, 40.4, 12, 4.8, 7.5],
  [T.rise + 1.4, 11, 12, 40, 10, 14, -20], [T.stars, 12.5, 9, 48, 14, 58, -62], [T.end, 12.5, 10, 50, 14, 59, -62],
];
