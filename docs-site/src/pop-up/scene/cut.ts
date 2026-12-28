/** What the pop-up is made of: sheets of coloured paper with a cream edge, and words printed on them. */
import {
  Color, CylinderGeometry, ExtrudeGeometry, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Shape, Vector2, type Material, type Object3D,
} from 'three';
import { printed, put, solid, type V } from '../../film/things.ts';

export const INK = '#2a1d10';
export const CREAM = '#fff8e6';
/** Green begins and ends, orange is a step, and blue is a decision, as in most flowcharts. */
export const KINDS = { end: ['#4fd58a', '#2fb56c'], step: ['#ffa94d', '#f98a2b'], rule: ['#69a8ff', '#3f84ee'] } as const;

const paints = new Map<string, MeshLambertMaterial>();
/** A matte colour. The same colour is the same material. */
export function paint(color: string): MeshLambertMaterial {
  if (!paints.has(color)) paints.set(color, new MeshLambertMaterial({ color }));
  return paints.get(color)!;
}
/** Plain paper that takes on its colour from one point outwards, like paint that is poured over it. */
export function dyed(plain: string, color: string, [x, y]: readonly [number, number], reach: number) {
  const far = { value: 0 };
  const material = new MeshLambertMaterial({ color });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uFar: far, uPlain: { value: new Color(plain) }, uFrom: { value: new Vector2(x, y) } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSpot;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = position.xy;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFar; uniform vec3 uPlain; uniform vec2 uFrom; varying vec2 vSpot;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uPlain, smoothstep(uFar - 0.2, uFar, distance(vSpot, uFrom)));');
  };
  /** 0 is plain, and 1 is all of its colour. */
  return { material, pour: (much: number) => { far.value = much * (reach + 0.3); } };
}
export const oblong = (w: number, h: number, round = 0.4, y = 0) => {
  const r = Math.min(round, w / 2 - 0.001, h / 2 - 0.001);
  const [a, b] = [w / 2 - r, h / 2 - r];
  return new Shape().absarc(a, y + b, r, 0, Math.PI / 2, false).absarc(-a, y + b, r, Math.PI / 2, Math.PI, false).absarc(-a, y - b, r, Math.PI, Math.PI * 1.5, false).absarc(a, y - b, r, Math.PI * 1.5, Math.PI * 2, false);
};
export const disc = (r: number, x = 0, y = 0) => new Shape().absarc(x, y, r, 0, Math.PI * 2, false);
export const poly = (points: readonly (readonly [number, number])[]) => { const shape = new Shape(); points.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y))); return shape.closePath(); };
/** Six sides: a decision. */
export const six = (w: number, h: number, point = 1.7) => poly([[-w / 2 + point, -h / 2], [w / 2 - point, -h / 2], [w / 2, 0], [w / 2 - point, h / 2], [-w / 2 + point, h / 2], [-w / 2, 0]]);
/** A wall that stands on y = 0, with a gate in it that has a round top. */
export const wall = (w: number, h: number, gate: number, tall: number, r = 0.3) =>
  new Shape().moveTo(gate / 2, 0).lineTo(w / 2, 0).lineTo(w / 2, h - r).quadraticCurveTo(w / 2, h, w / 2 - r, h).lineTo(-w / 2 + r, h).quadraticCurveTo(-w / 2, h, -w / 2, h - r)
    .lineTo(-w / 2, 0).lineTo(-gate / 2, 0).lineTo(-gate / 2, tall - gate / 2).absarc(0, tall - gate / 2, gate / 2, Math.PI, 0, true).lineTo(gate / 2, 0);

/** A sheet that is cut out. It lies in x and y, and its face looks along z. The cut edge is cream. With `lit` no shadow falls on it, so that words on it can always be read. */
export function sheet(to: Object3D, shape: Shape, color: string | Material, at: V = [0, 0, 0], { thick = 0.14, edge = CREAM, shadow = true, lit = false }: { thick?: number; edge?: string | Material; shadow?: boolean; lit?: boolean } = {}) {
  const made = new ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 18 }).translate(0, 0, -thick);
  const as = (what: string | Material) => (typeof what === 'string' ? paint(what) : what);
  return solid(to, made, [lit && typeof color === 'string' ? new MeshBasicMaterial({ color }) : as(color), as(edge)], at, shadow);
}
export const stick = (to: Object3D, long: number, at: V, r = 0.07, color = '#c98d4b') => solid(to, new CylinderGeometry(r, r, long, 8).translate(0, long / 2, 0), paint(color), at);

const SANS = "'Bricolage Grotesque', Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const MONO = "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
export const fontOf = (px: number, mono = false, weight = mono ? 600 : 750) => `${weight} ${px}px ${mono ? MONO : SANS}`;
export interface Words extends Mesh<PlaneGeometry, MeshBasicMaterial> { readonly wide: number }
/** Words printed on a plane. `high` is the size of the letters on the sheet. */
export function words(to: Object3D, text: string, high: number, at: V, { color = INK, mono = false, weight, from = 'middle', most = Infinity }: { color?: string; mono?: boolean; weight?: number; from?: 'left' | 'middle'; most?: number } = {}): Words {
  const px = 72;
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d')!;
  const font = fontOf(px, mono, weight);
  pen.font = font;
  canvas.width = Math.ceil(pen.measureText(text).width) + 8;
  canvas.height = Math.ceil(px * 1.4);
  const map = printed(canvas, [font], () => {
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.font = font;
    pen.fillStyle = '#ffffff';
    pen.textBaseline = 'middle';
    pen.fillText(text, 4, canvas.height / 2, canvas.width - 8);
  });
  const small = Math.min(1, most / ((canvas.width * high) / px));
  const wide = ((canvas.width * high) / px) * small;
  const plane = new PlaneGeometry(wide, ((canvas.height * high) / px) * small);
  if (from === 'left') plane.translate(wide / 2, 0, 0);
  const mesh = put(to, new Mesh(plane, new MeshBasicMaterial({ map, color, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })), at) as unknown as Words & { wide: number };
  mesh.wide = wide;
  mesh.renderOrder = 2;
  return mesh;
}
/** Shows a thing as large as it is now. A thing without a size is not drawn. */
export const size = (what: Object3D, much: number) => { what.visible = much > 0.002; if (what.visible) what.scale.setScalar(much); };
/** What moves with the story: `t` is the moment, and `clock` goes on by itself. */
export type Act = (t: number, clock: number) => void;
