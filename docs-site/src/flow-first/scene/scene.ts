/** The home page film in 3D: the light, and the parts that play in it. Where it is seen from is in eye.ts. */
import { AmbientLight, DirectionalLight, Group, HemisphereLight, LineSegments, NeutralToneMapping, PCFShadowMap, Scene, WebGLRenderer, type BufferGeometry, type LineBasicMaterial } from 'three';
import { NIGHT, put, wear } from '../../film/look.ts';
import { paper } from '../../film/paper.ts';
import { OLD } from '../plan.ts';
import type { Film } from '../play.ts';
import type { Runs } from '../script.ts';
import { world } from '../worlds.ts';
import { helper, mind } from './bot.ts';
import { guesses, sheets, strips } from './code.ts';
import { eye } from './eye.ts';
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
  const { camera, resize, look } = eye();
  const sun = new DirectionalLight('#fff4e0', 2.3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.normalBias = 0.05;
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 20, bottom: -20, near: 1, far: 80 });
  const front = new DirectionalLight('#ffffff', 0.85); // so that faces and boards are not in their own shadow
  scene.add(sun, sun.target, front, front.target, new HemisphereLight('#dfe6ff', '#5b4a8a', 1.3), new AmbientLight('#ffffff', 0.45));
  wear(NIGHT); // its words are always light and its sky dark, whatever the theme of the site
  const play = parts(scene, runs);
  const ground = put(scene, new Group());
  paper(ground, 0)(false);
  const lines = (ground.children[0] as LineSegments<BufferGeometry, LineBasicMaterial>).material;

  return {
    resize(width, height, density, words) {
      renderer.setPixelRatio(density);
      renderer.setSize(width, height, false);
      resize(width, height, words);
    },
    draw(t, clock) {
      const { x, z } = look(t, clock);
      sun.position.set(x - 11, 28, z > 4 ? 4 : -5);
      sun.target.position.set(x, 0, z > 4 ? 9 : 0);
      front.position.set(x + 6, 14, 40);
      front.target.position.set(x, 0, 0);
      ground.position.x = Math.round(x / 4.2) * 4.2; // the paper goes on under wherever the eye is
      const { grid, order } = world(t);
      lines.color.setRGB(grid[0] / 255, grid[1] / 255, grid[2] / 255, 'srgb');
      lines.opacity = order;
      play(t, clock);
      renderer.render(scene, camera);
    },
  };
}
