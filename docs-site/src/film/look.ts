/** What the table is made of: its colours by night and by day, printed words, slabs, tubes and the footprint. */
import {
  CanvasTexture, CatmullRomCurve3, Color, ExtrudeGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Shape, SRGBColorSpace, TubeGeometry, Vector3,
  type BufferGeometry, type Material, type Object3D,
} from 'three';
import { clamp } from './math.ts';

const NIGHT = {
  grid: '#33457f', tile: '#34468f', words: '#eef2ff', dim: '#a3b3e4', line: '#6f97ff', slot: '#0d1538', gold: '#ffc83a', green: '#35e09a', blue: '#6bb0ff', warn: '#ff9d5c',
  paper: '#f7f1df', ink: '#1b2350', soft: '#6a6f8f', read: '#2563c9', wrote: '#8a5a00', panel: '#1b2657', onGold: '#2b1e00', shade: '#000000',
};
export type Role = keyof typeof NIGHT;
const DAY: Record<Role, string> = {
  grid: '#b9c8ee', tile: '#ffffff', words: '#16204a', dim: '#5d6b99', line: '#4d78e6', slot: '#dbe4f8', gold: '#ffbe1a', green: '#12b272', blue: '#2f74ea', warn: '#e8641b',
  paper: '#fffaf0', ink: '#1b2350', soft: '#6a6f8f', read: '#2563c9', wrote: '#8a5a00', panel: '#ffffff', onGold: '#2b1e00', shade: '#24366f',
};
/** The colours as they are now. Everything points at these, so a change of theme is one call. */
export const colour = Object.fromEntries(Object.entries(NIGHT).map(([role, hex]) => [role, new Color(hex)])) as Record<Role, Color>;
const worn = new Map<Material & { color: Color }, Role>();
export function wear(day: boolean) {
  for (const role of Object.keys(NIGHT) as Role[]) colour[role].set((day ? DAY : NIGHT)[role]);
  for (const [material, role] of worn) material.color.copy(colour[role]);
}
const dress = <M extends Material & { color: Color }>(material: M, role: Role): M => {
  material.color.copy(colour[role]);
  worn.set(material, role);
  return material;
};

export type Matter = MeshStandardMaterial;
export const matter = (role: Role, more: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}): Matter => dress(new MeshStandardMaterial({ roughness: 0.42, metalness: 0.08, ...more }), role);
/** A material that gives its own light. `lit` is how much. */
export const glow = (role: Role, lit = 0.6) => {
  const material = matter(role, { roughness: 0.5, transparent: true });
  material.emissive = colour[role];
  material.emissiveIntensity = lit;
  return material;
};

export type V = readonly [number, number, number];
export const put = <T extends Object3D>(to: Object3D, what: T, [x, y, z]: V = [0, 0, 0]): T => {
  what.position.set(x, y, z);
  to.add(what);
  return what;
};
export const solid = (to: Object3D, shape: BufferGeometry, material: Material, at: V = [0, 0, 0], shadow = true) => {
  const mesh = put(to, new Mesh(shape, material), at);
  mesh.castShadow = mesh.receiveShadow = shadow;
  return mesh;
};

function roundRect(w: number, h: number, r: number) {
  const [x, y] = [w / 2, h / 2];
  const shape = new Shape();
  shape.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  shape.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return shape;
}
/** The box of a fork: its two ends come to a point, as in any flowchart. */
function pointed(w: number, h: number) {
  const [x, y] = [w / 2, h / 2];
  return new Shape().moveTo(-x + 0.6, -y).lineTo(x - 0.6, -y).lineTo(x, 0).lineTo(x - 0.6, y).lineTo(-x + 0.6, y).lineTo(-x, 0).closePath();
}
/** A slab with soft edges. Its face is at z = 0, so that whatever lies on it starts there. */
export function slab(w: number, h: number, deep: number, { round = 0.22, fork = false } = {}) {
  const bevel = Math.min(0.05, deep / 3);
  const shape = fork ? pointed(w - bevel * 2, h - bevel * 2) : roundRect(w - bevel * 2, h - bevel * 2, Math.min(round, h / 2 - bevel - 0.001));
  const made = new ExtrudeGeometry(shape, { depth: deep - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 8 });
  return made.translate(0, 0, -deep + bevel);
}
export const tube = (points: readonly V[], r: number, bits = 48) => new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p)), false, 'catmullrom', 0.5), bits, r, 8);

const SANS = "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const MONO = "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
/** What a pen writes on a canvas in one font. When the font comes late, it is all written once more. */
export function printed(canvas: HTMLCanvasElement, font: string, write: () => void): CanvasTexture {
  write();
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  if (!document.fonts.check(font)) document.fonts.load(font).then(() => { write(); map.needsUpdate = true; }, () => {}); // without it, the letters of the computer stay
  return map;
}
interface Words extends Mesh<PlaneGeometry, MeshBasicMaterial> { readonly wide: number }
interface Type { readonly role?: Role; readonly weight?: number; readonly mono?: boolean; readonly from?: 'left' | 'middle' }
/** Words printed on a plane, in white, so that a role can colour them. `high` is the size of the type on the table. */
export function words(to: Object3D, text: string, high: number, at: V, { role = 'words', weight = 650, mono = false, from = 'left' }: Type = {}): Words {
  const px = 80;
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d')!;
  const font = `${weight} ${px}px ${mono ? MONO : SANS}`;
  pen.font = font;
  canvas.width = Math.ceil(pen.measureText(text).width) + 8;
  canvas.height = Math.ceil(px * 1.4);
  const map = printed(canvas, font, () => {
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.font = font;
    pen.fillStyle = '#ffffff';
    pen.textBaseline = 'middle';
    pen.fillText(text, 4, canvas.height / 2, canvas.width - 8);
  });
  const wide = (canvas.width * high) / px;
  const plane = new PlaneGeometry(wide, (canvas.height * high) / px);
  if (from === 'left') plane.translate(wide / 2, 0, 0);
  const material = dress(new MeshBasicMaterial({ map, transparent: true, toneMapped: false, depthWrite: false }), role);
  const mesh = put(to, new Mesh(plane, material), at) as unknown as Words & { wide: number };
  mesh.wide = wide;
  mesh.renderOrder = 2;
  return mesh;
}
export const fade = (what: { visible: boolean; material: Material }, much: number) => {
  what.visible = much > 0.01;
  what.material.opacity = clamp(much);
};

/** A left foot and a right one, toes forward, flat on their sole. */
const foot = (side: 1 | -1) => {
  const at = (x: number) => x * side;
  const sole = new Shape().moveTo(at(-0.02), -0.5);
  sole.bezierCurveTo(at(-0.2), -0.5, at(-0.2), -0.28, at(-0.17), -0.12);
  sole.bezierCurveTo(at(-0.14), 0.02, at(-0.27), 0.06, at(-0.25), 0.18);
  sole.bezierCurveTo(at(-0.22), 0.34, at(0.13), 0.38, at(0.21), 0.27);
  sole.bezierCurveTo(at(0.29), 0.16, at(0.19), 0.02, at(0.13), -0.1);
  sole.bezierCurveTo(at(0.1), -0.22, at(0.18), -0.5, at(-0.02), -0.5);
  const toes = ([[0.16, 0.45, 0.085], [0.02, 0.5, 0.06], [-0.095, 0.48, 0.052], [-0.19, 0.43, 0.046], [-0.268, 0.36, 0.04]] as const).map(([x, y, r]) => {
    const toe = new Shape();
    toe.absarc(at(x), y, r, 0, Math.PI * 2, false);
    return toe;
  });
  return new ExtrudeGeometry([sole, ...toes], { depth: 0.03, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2, curveSegments: 10 });
};
export const feet = () => [foot(1), foot(-1)] as const;

/** A round patch of light. */
export function patch(role: Role, size: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const pen = canvas.getContext('2d')!;
  const light = pen.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [stop, much] of [[0, 0.9], [0.3, 0.42], [0.65, 0.1], [1, 0]] as const) light.addColorStop(stop, `rgb(255 255 255 / ${much})`);
  pen.fillStyle = light;
  pen.fillRect(0, 0, 128, 128);
  const material = dress(new MeshBasicMaterial({ map: new CanvasTexture(canvas), transparent: true, depthWrite: false, toneMapped: false }), role);
  const mesh = new Mesh(new PlaneGeometry(size, size), material);
  mesh.renderOrder = 1;
  return mesh;
}
