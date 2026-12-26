/** The table, its light and the eye above it. `draw` puts everything where it is for a point of the story, so the film can run backwards. */
import { AmbientLight, DirectionalLight, Group, HemisphereLight, NeutralToneMapping, OrthographicCamera, PCFShadowMap, Scene, Vector3, WebGLRenderer } from 'three';
import type { Run } from '../../order/record.ts';
import type { Picture } from '../scroll.ts';
import { cameraKeys } from '../script.ts';
import { through } from '../../film/math.ts';
import { around } from './around.ts';
import { chart } from './chart.ts';
import { ledger } from './ledger.ts';
import { wear } from '../../film/look.ts';
import { DAYLIGHT, EMBER } from '../../film/palette.ts';
import { paper } from '../../film/paper.ts';
import { walk } from './walk.ts';

const ABOVE = 0.92; // how steeply the eye looks down, in radians
const isDay = () => document.documentElement.dataset.theme === 'light';

/** All that plays on the table. It needs no screen, so a test can play it. */
export function parts(to: Group, run: Run) {
  const step = walk(to);
  const acts = [chart(to, run), ledger(to, run), around(to, run)];
  return (at: number, clock: number, day: boolean) => {
    for (const act of acts) act(at, clock);
    step(at, clock, day);
  };
}

export function table(run: Run) {
  return (canvas: HTMLCanvasElement): Picture => {
    const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.toneMapping = NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    const scene = new Scene();
    const eye = new OrthographicCamera(-1, 1, 1, -1, 1, 160);
    const sun = new DirectionalLight('#fff4e0', 2.3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.radius = 5;
    sun.shadow.normalBias = 0.05;
    Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 22, bottom: -22, near: 1, far: 90 });
    const fill = new HemisphereLight('#dfe6ff', '#5b4a8a', 1.3);
    const soft = new AmbientLight('#ffffff', 0.45);
    scene.add(sun, sun.target, fill, soft);

    const all = new Group();
    scene.add(all);
    const lay = paper(scene);
    const play = parts(all, run);
    let aspect = 1;
    let day: boolean | undefined;
    const target = new Vector3();

    return {
      resize(width, height, density) {
        renderer.setPixelRatio(density);
        renderer.setSize(width, height, false);
        aspect = width / height;
      },
      draw(at, clock) {
        if (day !== isDay()) {
          day = isDay();
          wear(day ? DAYLIGHT : EMBER);
          lay(day);
          [sun.intensity, fill.intensity, soft.intensity] = day ? [1.9, 1.7, 1] : [2.3, 1.3, 0.45];
        }
        const keys = cameraKeys(aspect < 1);
        const [x, z, wide, turn] = [1, 2, 3, 4].map((which) => through(keys, at, which)) as [number, number, number, number];
        // a phone sees as much of the width; a very wide window still sees enough of the height
        const high = Math.max(wide / aspect, aspect > 1 ? wide * 0.5 : 0);
        Object.assign(eye, { left: (-high * aspect) / 2, right: (high * aspect) / 2, top: high / 2, bottom: -high / 2 });
        eye.updateProjectionMatrix();
        // on a phone the words stand over the scene, so the scene sits lower
        target.set(x, 0, aspect < 1 ? z - high * 0.1 : z);
        const sway = turn + Math.sin(clock * 0.3) * 0.012;
        eye.position.set(x + Math.sin(sway) * Math.cos(ABOVE) * 70, Math.sin(ABOVE) * 70, target.z + Math.cos(sway) * Math.cos(ABOVE) * 70);
        eye.lookAt(target);
        sun.position.set(x - 12, 32, z - 6);
        sun.target.position.set(x, 0, z);
        play(at, clock, day);
        renderer.render(scene, eye);
      },
    };
  };
}
