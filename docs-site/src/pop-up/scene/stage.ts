/** The stage: the renderer, the sun and the shadows. What stands on it comes from the story. */
import { Color, DirectionalLight, HemisphereLight, NoToneMapping, PCFShadowMap, Scene, SRGBColorSpace, Vector2, WebGLRenderer, type Object3D } from 'three';
import type { Script } from '../play.ts';
import type { Act } from './cut.ts';
import type { Eye, Rooms } from './eye.ts';

/** The film as the stage knows it. */
export interface Plot extends Script {
  readonly eye: Eye;
  /** Puts everything on the stage. */
  readonly parts: (to: Object3D) => Act;
}
export interface Picture {
  resize(width: number, height: number, density: number, rooms: Rooms): void;
  /** `clock` goes on for what moves by itself, and `lean` is where the mouse is, from -1 to 1. */
  draw(t: number, clock: number, lean: readonly [number, number]): void;
  /** Gets everything ready that is not in the first picture, a little at a time, so that the film does not stop for it later. */
  prepare(): Promise<void>;
}
const wait = (long: number) => new Promise((done) => setTimeout(done, long));

export function open(canvas: HTMLCanvasElement, { stops, light, eye: { camera, at, resize, look }, parts }: Plot, narrow: boolean): Picture {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene();
  const sky = new Color();
  scene.background = sky;
  const air = new HemisphereLight('#ffffff', '#ffeccb', Math.PI * 0.66);
  const sun = new DirectionalLight('#fff4dc', Math.PI * 0.55);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(narrow ? 1536 : 2048);
  sun.shadow.normalBias = 0.06;
  sun.shadow.radius = 3;
  scene.add(air, sun, sun.target);
  const act = parts(scene);

  const show: Picture['draw'] = (t, clock, lean) => {
    look(t, clock, lean);
    const { behind: [red, green, blue] } = light(t);
    sky.setRGB(red / 255, green / 255, blue / 255, SRGBColorSpace);
    act(t, clock);
    // the shadows are as sharp as they can be for what is seen now
    const reach = Math.min(62, Math.max(16, camera.position.distanceTo(at) * 0.95));
    const box = sun.shadow.camera;
    if (Math.abs(box.right - reach) > reach * 0.04) { [box.left, box.right, box.top, box.bottom, box.near, box.far] = [-reach, reach, reach, -reach, 1, 190]; box.updateProjectionMatrix(); }
    sun.target.position.set(at.x, 0, at.z);
    sun.position.set(at.x - 32, 52, at.z + 40);
    renderer.render(scene, camera);
  };
  let again = () => {}; // draws the picture of now
  return {
    resize(width, high, dense, rooms) {
      renderer.setPixelRatio(dense);
      renderer.setSize(width, high, false);
      resize(width, high, rooms);
    },
    draw(...now) { again = () => show(...now); again(); },
    async prepare() {
      await renderer.compileAsync(scene, camera);
      for (const moment of stops) {
        await wait(80);
        // drawn in a corner, and covered by the picture of now before anybody can see it
        const { x, y } = renderer.getSize(new Vector2());
        renderer.setViewport(0, 0, 4, 4);
        show(moment, 0, [0, 0]);
        renderer.setViewport(0, 0, x, y);
        again();
      }
    },
  };
}
