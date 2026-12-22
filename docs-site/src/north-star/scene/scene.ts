/** The home page film in 3D: the camera, the light, and the parts that play in it. */
import { AmbientLight, DirectionalLight, Group, HemisphereLight, MathUtils, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import type { Run } from '../../order/record.ts';
import { put, wear } from '../../film/look.ts';
import { clamp, lerp, through, win } from '../../film/math.ts';
import { paper } from '../../film/paper.ts';
import type { Film } from '../play.ts';
import { T } from '../script.ts';
import { question } from './ask.ts';
import { helper, mind } from './bot.ts';
import { guesses, sheets, strips } from './code.ts';
import { flow } from './flow.ts';
import { sky } from './sky.ts';
import { shine, type Act } from './stage.ts';
import { walker } from './walk.ts';

export function northStar(canvas: HTMLCanvasElement, run: Run): Film {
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
  paper(table, 10.5)(false);
  const [dot, cross] = [shine(false), shine(true)];
  const acts: readonly Act[] = [sheets(table), strips(table), guesses(table), mind(table), flow(table, run), walker(scene, dot, run), question(table, run), helper(table), sky(scene, dot, cross)];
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
      at.set(x + Math.sin(clock * 0.22) * 0.35, y + Math.sin(clock * 0.31) * 0.2, z);
      to.set(tx, ty, tz);
      eye.position.copy(at);
      eye.lookAt(to);
      const over = clamp(tx, 0, 21);
      sun.position.set(over - 11, 28, -5);
      sun.target.position.set(over, 0, 0);
      for (const act of acts) act(t, clock);
      renderer.render(scene, eye);
    },
  };
}

/** When, where the eye is, and what it looks at. The words stand in the top left corner, or in the middle of the left side at both ends of the film. */
const EYE = [
  [0, 16.6, 7.6, 17, 15.2, 1.9, 0], [3, 16.4, 9.5, 18, 15, 1.3, -0.6], [T.read + 0.7, 14.6, 22.5, 20, 14.6, 0, -4.3], [T.forget, 14.8, 22, 19.4, 14.8, 0, -4.3], [T.run + 0.6, 15, 21.5, 20, 15, 0, -3], [T.snap, 15.3, 20.6, 19, 15.3, 0, -2.8],
  [T.flow + 0.6, 10.4, 22.4, 19.6, 10.4, 0, -2.7], [T.built, 11.2, 22.4, 19.6, 11.2, 0, -2.7],
  [T.walk + 0.3, 0.6, 16.5, 15.5, 0.6, 0, -1.9], [T.walk + 1.2, 1.2, 16.5, 15.5, 1.2, 0, -1.9], [T.stood, 18.6, 17.5, 16.5, 18.6, 0, -1.8], [T.back + 0.4, 18.6, 17.5, 16.5, 18.6, 0, -1.8], [T.found, -0.8, 16.5, 15.5, -0.8, 0, -1.9], [T.found + 1.4, -0.8, 16.5, 15.5, -0.8, 0, -1.9],
  [T.rise + 1.2, 6, 11, 34, 5, 10, -20], [T.stars, 8, 9, 38, 3, 47, -62], [T.end, 8, 10, 40, 2, 49, -62],
];
const PHONE = [
  [0, 19, 12, 21, 19, 5.6, 0], [3, 18.4, 14, 22, 18.2, 5, 0], [T.read + 0.7, 16.4, 34, 29, 16.4, 0, -5.6], [T.forget, 16.4, 33.5, 28.6, 16.4, 0, -5.6], [T.snap, 16.6, 33, 28, 16.6, 0, -5],
  [T.flow + 0.5, 3, 25, 20, 3, 0, -5], [T.drop, 1.5, 22, 18, 1.5, 0, -4.4], [T.built - 0.4, 19, 22, 18, 19, 0, -4.4],
  [T.walk + 0.3, -0.4, 17.5, 15, -0.4, 0, -3.4], [T.walk + 1.2, 0, 17.5, 15, 0, 0, -3.4], [T.stood, 21.6, 18, 15.5, 21.6, 0, -3.4], [T.back + 0.4, 21.6, 18, 15.5, 21.6, 0, -3.4], [T.found, 1.2, 17.5, 15, 1.2, 0, -3.4], [T.found + 1.4, 1.2, 17.5, 15, 1.2, 0, -3.4],
  [T.rise + 1.2, 8, 12, 40, 9, 14, -20], [T.stars, 12.5, 9, 48, 14, 58, -62], [T.end, 12.5, 10, 50, 14, 59, -62],
];
