/** What the table is made of: its colours, printed words, slabs, tubes and patches of light. */
import {
  CanvasTexture, CatmullRomCurve3, Color, ExtrudeGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Shape, TubeGeometry, Vector3, type Material, type Object3D,
} from 'three';
import { printed, put, type V } from '../../film/things.ts';
import { PAINTS, type Role } from './palette.ts';

export const colour = Object.fromEntries(Object.entries(PAINTS).map(([role, hex]) => [role, new Color(hex)])) as Record<Role, Color>;
const dress = <M extends Material & { color: Color }>(material: M, role: Role): M => {
  material.color.copy(colour[role]);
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
/** What a step of the order looks like: it begins or ends, it decides, or it is a step like the others. */
export function boxOf(stage: string): { readonly role: 'ends' | 'fork' | 'tile'; readonly fork: boolean; readonly round: number } {
  const role = stage === 'pick' ? 'fork' : stage === 'add' || stage === 'day' ? 'ends' : 'tile';
  return { role, fork: role === 'fork', round: role === 'ends' ? 1 : 0.22 };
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
  const map = printed(canvas, [font], () => {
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
