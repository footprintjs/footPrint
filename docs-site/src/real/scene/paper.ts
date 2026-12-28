/** Real paper: it takes the light of the sun, throws shadows, and lets a little light through. */
import { BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Mesh, MeshStandardMaterial, PlaneGeometry, type Texture } from 'three';
import type { Facet } from '../../flight/fold.ts';
import { SUN } from './air.ts';

/** Paper with a picture on its front. Where `plain` is 1, and on its back, there is only the paper, with a trace of the print. */
export function paper(map: Texture | null, colour: string, through = 0.3): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ map, color: '#ffffff', roughness: 0.93, metalness: 0, side: DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uSun: { value: SUN }, uPaper: { value: new Color(colour) }, uThrough: { value: through } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float plain; varying float vPlain;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlain = plain;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPlain; uniform vec3 uSun, uPaper; uniform float uThrough;')
      .replace('#include <map_fragment>', map ? 'vec4 print = texture2D(map, vMapUv); diffuseColor.rgb = mix(uPaper, print.rgb, gl_FrontFacing ? 1. - vPlain : .1 * (1. - vPlain));' : 'diffuseColor.rgb = uPaper;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1., .93, .8) * uThrough * max(0., -dot(normalize(normal), uSun));')
      // in full sun paper keeps its colour: much light only comes near to white, and never goes over it
      .replace('#include <opaque_fragment>', 'const vec3 EYE = vec3(.3, .6, .1); float lit = dot(outgoingLight, EYE) / max(1e-4, dot(diffuseColor.rgb, EYE)); outgoingLight *= (lit < .74 ? lit : .74 + .28 * (1. - exp((.74 - lit) / .28))) / max(1e-4, lit);\n#include <opaque_fragment>');
  };
  return material;
}

const MOST = 16 * 3; // the plane never has more triangles than this
/** The folded sheet as one thing of paper. Its corners are set again for every picture. */
export function folded(map: Texture, colour: string) {
  const shape = new BufferGeometry();
  const make = (name: string, each: number) => { const one = new BufferAttribute(new Float32Array(MOST * each), each).setUsage(DynamicDrawUsage); shape.setAttribute(name, one); return one; };
  const [position, normal, uv, plain] = [make('position', 3), make('normal', 3), make('uv', 2), make('plain', 1)];
  const mesh = new Mesh(shape, paper(map, colour, 0.34));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  /** `wide` and `high` are the size of the window in which the corners are counted from the top left. */
  const set = (facets: readonly Facet[], { wide, high }: { wide: number; high: number }) => {
    let n = 0;
    for (const { corners, places, printed } of facets) {
      const at = corners.map(([x, y, z]) => [x - wide / 2, high / 2 - y, z] as const);
      // seen with y upwards the corners go around the other way
      const [a, b, c] = [at[0]!, at[2]!, at[1]!];
      const [u, v] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]] as const;
      const [nx, ny, nz] = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      const long = Math.hypot(nx, ny, nz) || 1;
      for (let i = 1; i < corners.length - 1; i++) {
        for (const k of [0, i + 1, i]) {
          position.setXYZ(n, ...at[k]!);
          normal.setXYZ(n, nx / long, ny / long, nz / long);
          uv.setXY(n, (places[k]![0] + 1) / 2, 1 - places[k]![1]);
          plain.setX(n, printed ? 0 : 1);
          n++;
        }
      }
    }
    shape.setDrawRange(0, n);
    for (const one of [position, normal, uv, plain]) one.needsUpdate = true;
  };
  return { mesh, set };
}

const [ACROSS, DOWN] = [14, 2];
/** A strip of paper with words on it, one unit wide and high. */
export function strip(map: Texture, colour: string) {
  const shape = new PlaneGeometry(1, 1, ACROSS, DOWN);
  shape.setAttribute('plain', new BufferAttribute(new Float32Array((ACROSS + 1) * (DOWN + 1)), 1));
  const mesh = new Mesh(shape, paper(map, colour, 0.42));
  mesh.castShadow = mesh.receiveShadow = true;
  let now = NaN;
  /** Bends its ends up by so many pixels, a little more on one side. */
  const bend = (much: number, more = 0) => {
    const key = Math.round(much * 8) + more * 1000;
    if (key === now) return;
    now = key;
    const at = shape.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < at.count; i++) { const [x, y] = [at.getX(i), at.getY(i)]; at.setZ(i, much * (4 * x * x - 0.3) * (1 + more * x) + much * 0.35 * y * x); }
    at.needsUpdate = true;
    shape.computeVertexNormals();
  };
  return { mesh, bend };
}
