/** What both films do with things: put them somewhere, let them fade, and print words on them. */
import { CanvasTexture, Mesh, SRGBColorSpace, type BufferGeometry, type Material, type Object3D } from 'three';
import { clamp } from './math.ts';

export type V = readonly [x: number, y: number, z: number];
export const put = <T extends Object3D>(to: Object3D, what: T, [x, y, z]: V = [0, 0, 0]): T => {
  what.position.set(x, y, z);
  to.add(what);
  return what;
};
export const solid = <S extends BufferGeometry, M extends Material | Material[]>(to: Object3D, shape: S, material: M, at: V = [0, 0, 0], shadow = true) => {
  const mesh = put(to, new Mesh(shape, material), at);
  mesh.castShadow = mesh.receiveShadow = shadow;
  return mesh;
};
export const fade = (what: { visible: boolean; material: Material }, much: number) => {
  what.visible = much > 0.01;
  what.material.opacity = clamp(much);
};
/** What a pen writes on a canvas in some fonts. When one of them comes late, it is all written once more. */
export function printed(canvas: HTMLCanvasElement, fonts: readonly string[], write: () => void): CanvasTexture {
  write();
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const late = fonts.filter((font) => !document.fonts.check(font));
  if (late.length) Promise.all(late.map((font) => document.fonts.load(font))).then(() => { write(); map.needsUpdate = true; }, () => {}); // without it, the letters of the computer stay
  return map;
}
