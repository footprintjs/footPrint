/**
 * A window into the real world: one see-through canvas over a picture, with the sun of that picture. One unit is one
 * pixel of the page. x goes to the right, y goes up from the middle of the canvas, and z comes towards the reader.
 */
import {
  AmbientLight, BackSide, DirectionalLight, Mesh, MeshBasicMaterial, NoToneMapping, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, ShaderMaterial, ShadowMaterial, SphereGeometry, Vector3, WebGLRenderer, Color,
} from 'three';

/** Where the sun is in all pictures of the real world: up to the left, and in front. The pictures were made with it, too (../bake/). */
export const SUN = new Vector3(-0.485, 0.62, 0.616).normalize();
/** So far away is the eye. */
const EYE = 1500;
/** How dark a shadow is, and of which colour: on stone in the blue light of the sky, on yellow paper brown. */
const SHADE = { stone: ['#04101f', 0.5], paper: ['#6b4508', 0.34] } as const;

export interface Air {
  readonly scene: Scene;
  resize(wide: number, high: number, dense: number): void;
  /** The ground on which shadows fall: what it is made of, and how far down the window it reaches. Without it there is only air. */
  ground(of: keyof typeof SHADE, until?: number): void;
  sky(): void;
  draw(): void;
  readonly size: { readonly wide: number; readonly high: number };
}

/** What metal mirrors: blue air, a bright sun, and a darker ground. */
function around(renderer: WebGLRenderer) {
  const room = new Scene();
  room.add(new Mesh(new SphereGeometry(30, 32, 20), new ShaderMaterial({
    side: BackSide,
    vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying vec3 d; void main() { float y = normalize(d).y; vec3 up = mix(vec3(.78, .86, .95), vec3(.13, .3, .6), smoothstep(0., .7, y)); vec3 low = mix(vec3(.5, .52, .55), vec3(.09, .1, .13), smoothstep(0., .5, -y)); gl_FragColor = vec4(y > 0. ? up : low, 1.); }',
  })));
  const lamp = (much: number, w: number, h: number, at: Vector3) => {
    const one = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color('#fff1dc').multiplyScalar(much) }));
    one.position.copy(at);
    one.lookAt(0, 0, 0);
    room.add(one);
  };
  lamp(16, 7, 7, SUN.clone().multiplyScalar(16));
  lamp(2.2, 16, 5, new Vector3(6, 9, 14));
  lamp(1.6, 4, 16, new Vector3(14, 0, 6));
  const maker = new PMREMGenerator(renderer);
  const { texture } = maker.fromScene(room, 0.03, 0.1, 60);
  maker.dispose();
  return texture;
}

export function air(canvas: HTMLCanvasElement, sharp: number): Air {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene();
  scene.environment = around(renderer);
  scene.environmentIntensity = 0.5;
  const camera = new PerspectiveCamera(30, 1, 10, 4000);
  camera.position.z = EYE;
  const sun = new DirectionalLight('#fff1dc', Math.PI * 0.6);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(sharp);
  sun.shadow.radius = 3.4;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.5;
  scene.add(sun, sun.target, new AmbientLight('#dbe6fb', Math.PI * 0.34));
  const floor = new Mesh(new PlaneGeometry(1, 1), new ShadowMaterial({ transparent: true }));
  floor.receiveShadow = true;
  scene.add(floor);
  const size = { wide: 1, high: 1 };
  return {
    scene, size,
    resize(wide, high, dense) {
      Object.assign(size, { wide, high });
      renderer.setPixelRatio(dense);
      renderer.setSize(wide, high, false);
      camera.fov = (Math.atan(high / 2 / EYE) * 360) / Math.PI;
      camera.aspect = wide / high;
      camera.updateProjectionMatrix();
      const reach = Math.hypot(wide, high) * 0.56;
      const box = sun.shadow.camera;
      [box.left, box.right, box.top, box.bottom, box.near, box.far] = [-reach, reach, reach, -reach, 10, reach * 4];
      box.updateProjectionMatrix();
      sun.position.copy(SUN).multiplyScalar(reach * 2);
    },
    ground(of, until = size.high + 80) {
      floor.visible = until > 0;
      floor.material.color.set(SHADE[of][0]);
      floor.material.opacity = SHADE[of][1];
      floor.position.set(0, size.high / 2 - (until - 80) / 2, 0);
      floor.scale.set(size.wide * 1.3, Math.max(1, until + 80), 1);
    },
    sky() { floor.visible = false; },
    draw() { renderer.render(scene, camera); },
  };
}
