/** The home page film in 3D: the camera, the light, and the parts that play in it. */
import { AmbientLight, DirectionalLight, Group, HemisphereLight, MathUtils, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { put, wear } from '../../film/look.ts';
import { lerp, through, win } from '../../film/math.ts';
import { paper } from '../../film/paper.ts';
import { USUAL } from '../plan.ts';
import type { Film } from '../play.ts';
import { T, type Runs } from '../script.ts';
import { helper, mind } from './bot.ts';
import { guesses, sheets, strips } from './code.ts';
import { flow } from './flow.ts';
import { people } from './people.ts';
import { piles } from './pile.ts';
import { sky } from './sky.ts';
import { shine, type Act } from './stage.ts';
import { place, talk } from './talk.ts';
import { walker } from './walk.ts';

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
  scene.add(sun, sun.target, new HemisphereLight('#dfe6ff', '#5b4a8a', 1.3), new AmbientLight('#ffffff', 0.45));
  wear(false); // this film is always at night: it ends in the stars
  const table = put(scene, new Group());
  const there = place(table, USUAL);
  const ground = put(scene, new Group());
  paper(ground, 0)(false);
  const [dot, cross] = [shine(false), shine(true)];
  const acts: readonly Act[] = [flow(table, runs), walker(scene, dot, runs), sheets(there), strips(there), guesses(there), mind(there), piles(table, there), people(table), talk(table, there, runs), helper(table), sky(scene, dot, cross)];
  let aspect = 1;
  const [at, to] = [new Vector3(), new Vector3()];

  return {
    resize(width, height, density) {
      renderer.setPixelRatio(density);
      renderer.setSize(width, height, false);
      eye.aspect = aspect = width / height;
      // the chart is wide, so a window that is less wide sees more of the height
      eye.fov = aspect < 1 ? lerp(46, 35, win(0.55, 0.95, aspect)) : MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(15)) * Math.max(1, 1.65 / aspect)));
      eye.updateProjectionMatrix();
    },
    draw(t, clock) {
      const keys = aspect < 1 ? PHONE : EYE;
      const [x, y, z, tx, ty, tz] = [1, 2, 3, 4, 5, 6].map((which) => through(keys, t, which)) as [number, number, number, number, number, number];
      const aside = 4.5 * win(1.7, 2.5, aspect); // a very wide window has room to keep the picture clear of the words
      at.set(x - aside + Math.sin(clock * 0.22) * 0.35, y + Math.sin(clock * 0.31) * 0.2, z);
      to.set(tx - aside, ty, tz);
      eye.position.copy(at);
      eye.lookAt(to);
      sun.position.set(tx - 11, 28, tz > 4 ? 4 : -5);
      sun.target.position.set(tx, 0, tz > 4 ? 9 : 0);
      ground.position.x = Math.round(tx / 4.2) * 4.2; // the paper goes on under wherever the eye is
      for (const act of acts) act(t, clock);
      renderer.render(scene, eye);
    },
  };
}

/** When, where the eye is, and what it looks at. The words stand in the top left corner, or in the middle of the left side at both ends of the film. */
type Key = readonly [when: number, x: number, y: number, z: number, atX: number, atY: number, atZ: number];
const above = (when: number, x: number, y: number, z: number, atZ: number): Key => [when, x, y, z, x, 0, atZ];
const EYE: readonly Key[] = [
  [0, 12.3, 19.2, 27.6, 12.3, 0, -5.6], [T.read - 0.5, 12.3, 19.6, 27, 12.3, 0, -5.6],
  above(T.read + 0.4, USUAL + 16.2, 22.5, 20, -5), above(T.fill - 0.3, USUAL + 16.6, 22, 19.4, -5),
  above(T.fill + 0.6, 10.6, 22.4, 19.6, -3.9), above(T.built, 11, 22.4, 19.6, -3.9),
  above(T.walk + 0.1, 0.8, 16.5, 15.5, -1.9), above(T.walk + 0.9, 2.2, 16.5, 15.5, -1.9), above(T.stood, 19.4, 17.5, 16.5, -2.2), above(T.dig - 0.4, 19.4, 17.5, 16.5, -2.2),
  above(T.dig + 0.5, USUAL + 16.4, 21.5, 20, -4.5), above(T.snap + 0.2, USUAL + 16.6, 21, 19.4, -4.5),
  above(T.call + 0.7, 12.8, 26.4, 24, -4.4), above(T.words - 0.2, 12.7, 26.2, 23.6, -4.4),
  above(T.open + 0.4, 7.2, 15.6, 15, -1.9), above(T.rerun, 7.2, 15.6, 15, -1.9), above(T.rerun + 0.7, 4.4, 16.5, 15.5, -2.2), above(T.redone, 19, 17.5, 16.5, -2.4), above(T.piles - 0.6, 19, 17.5, 16.5, -2.4),
  [T.piles + 0.3, 10.8, 9, 28.4, 10.8, 2.3, 7.5], [T.rise, 10.8, 8.6, 27.2, 10.8, 2.3, 7.5],
  [T.rise + 1.4, 8, 10, 34, 5, 12, -20], [T.stars, 8, 9, 38, 3, 47, -62], [T.end, 8, 10, 40, 2, 49, -62],
];
const PHONE: readonly Key[] = [
  [0, 20.6, 14, 26, 20.4, 4.8, 0], [T.read - 0.5, 20.1, 14.4, 26.4, 19.9, 4.8, 0],
  above(T.read + 0.4, USUAL + 18.4, 37, 31.6, -6), above(T.fill - 0.3, USUAL + 18.4, 36.5, 31.2, -6),
  above(T.fill + 0.5, 2, 24, 19.5, -4.6), above(T.fill + 1.3, 16, 24, 19.5, -4.6), above(T.drop, 1.5, 22, 18, -4.4), above(T.reset, 12, 22, 18, -4.4), above(T.more, 14, 22, 18, -4.4), above(T.built - 0.2, 19, 22, 18, -4.4),
  above(T.walk + 0.1, -0.4, 17.5, 15, -3.4), above(T.walk + 0.8, 1, 17.5, 15, -3.4), above(T.stood, 22.4, 19, 16.5, -3.6), above(T.dig - 0.4, 22.4, 19, 16.5, -3.6),
  above(T.dig + 0.5, USUAL + 18.4, 37, 31.6, -6), above(T.snap + 0.2, USUAL + 18.4, 36.5, 31.2, -6),
  above(T.call + 0.7, 17.6, 22, 18.7, -4.4), above(T.trace, 17.6, 22, 18.7, -4.4), above(T.found, 5, 22, 18.7, -4.4), above(T.found + 0.8, 11.6, 21, 17.4, -4.6), above(T.words - 0.2, 11.6, 21, 17.4, -4.6),
  above(T.open + 0.4, 5.6, 22, 19, -4.2), above(T.tell, 5.6, 22, 19, -4.2), above(T.tell + 0.6, 9, 22, 19, -4.2), above(T.fix - 0.5, 9, 22, 19, -4.2), above(T.fix, 5.6, 22, 19, -4.2), above(T.rerun, 5.6, 22, 19, -4.2), above(T.rerun + 0.6, 4, 18, 15.5, -3.4), above(T.redone, 22.4, 19, 16.5, -3.6), above(T.piles - 0.6, 22.4, 19, 16.5, -3.6),
  [T.piles + 0.3, 10.4, 14.6, 33.6, 10.4, 4.6, 7.5], [T.rise, 10.4, 14.2, 33, 10.4, 4.8, 7.5],
  [T.rise + 1.4, 11, 12, 40, 10, 14, -20], [T.stars, 12.5, 9, 48, 14, 58, -62], [T.end, 12.5, 10, 50, 14, 59, -62],
];
