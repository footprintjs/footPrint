/** The end: seen from high above, the whole chart is the logo. Its shapes are those of public/favicon.svg. */
import { CatmullRomCurve3, Group, Mesh, MeshBasicMaterial, Shape, ShapeGeometry, TubeGeometry, Vector3, type Object3D } from 'three';
import { ease, win } from '../../film/math.ts';
import { fade, put } from '../../film/things.ts';
import { onSheet } from '../plan.ts';
import { T } from '../script.ts';
import { size, type Act } from './cut.ts';

const at = (x: number, y: number) => { const [a, b] = onSheet(x, y); return [a, -b] as const; };
function sole() {
  const shape = new Shape().moveTo(...at(33, 12.6));
  const bend = (...p: readonly number[]) => shape.bezierCurveTo(...at(p[0]!, p[1]!), ...at(p[2]!, p[3]!), ...at(p[4]!, p[5]!));
  bend(41.2, 12, 49, 16.4, 49, 25); bend(49, 33.8, 44.4, 38.4, 42.6, 46.2); bend(41.2, 52.8, 36, 60, 28.6, 60);
  bend(21.6, 60, 17.2, 54.6, 18.2, 47.8); bend(19, 42.4, 23.4, 39, 23.2, 33); bend(23, 28.4, 17.6, 27.4, 17.6, 21); bend(17.6, 15.4, 24.2, 13, 33, 12.6);
  return shape;
}
const line = (points: readonly (readonly [number, number])[], r: number) => new TubeGeometry(new CatmullRomCurve3(points.map(([x, y]) => { const [a, b] = onSheet(x, y); return new Vector3(a, 0, b); }), false, 'centripetal'), 60, r, 8).scale(1, 0.05, 1);

export function logo(to: Object3D): Act {
  const all = put(to, new Group());
  const flat = (shape: Shape, color: string, y: number) => {
    const mesh = put(all, new Mesh(new ShapeGeometry(shape, 40).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color, transparent: true })), [0, y, 0]);
    mesh.renderOrder = 3;
    return mesh;
  };
  // a clean sheet, larger than the window: what was drawn below it is gone, and so is its edge
  const clean = flat(new Shape().moveTo(-300, -300).lineTo(300, -300).lineTo(300, 300).lineTo(-300, 300).closePath(), '#fcf1cd', 0.1);
  const base = flat(sole(), '#c2501d', 0.12);
  const toes = ([[19.8, 6.9, 5], [31.2, 5.2, 3.5], [40.8, 6.2, 3.2], [48, 10.2, 2.9], [52.8, 16, 2.6]] as const).map(([x, y, r]) => { const one = flat(new Shape().absarc(0, 0, r, 0, Math.PI * 2, false), '#ffb800', 0.12); const [a, b] = onSheet(x, y); one.position.set(a, 0.12, b); return one; });
  const tube = (points: readonly (readonly [number, number])[], r: number, color: string, y: number) => { const one = put(all, new Mesh(line(points, r), new MeshBasicMaterial({ color, transparent: true })), [0, y, 0]); one.renderOrder = 4; return one; };
  const side = tube([[33.4, 27.5], [38.6, 24.4], [42.8, 19.7], [46.2, 13.6]], 1.6, '#ffb98f', 0.2);
  const main = tube([[28.4, 51.4], [29.4, 43], [31.6, 35.5], [33.4, 27.5], [29.8, 20.9], [25.6, 15.8], [21.6, 10.4]], 2, '#ffc700', 0.22);
  const rule = flat(new Shape().moveTo(0, 7.1).lineTo(7.1, 0).lineTo(0, -7.1).lineTo(-7.1, 0).closePath(), '#fff4da', 0.4);
  const begin = flat(new Shape().absarc(0, 0, 4.1, 0, Math.PI * 2, false), '#fff4da', 0.4);
  { const [a, b] = onSheet(33.4, 27.5); rule.position.set(a, 0.4, b); }
  { const [a, b] = onSheet(28.4, 51.4); begin.position.set(a, 0.4, b); }
  return (t) => {
    all.visible = t > T.logo - 0.2;
    if (!all.visible) return;
    fade(clean, ease.inOut(win(T.logo - 0.12, T.logo + 0.12, t)));
    fade(base, win(T.logo - 0.1, T.logo + 0.2, t));
    for (const one of [side, main]) fade(one, win(T.logo + 0.02, T.logo + 0.2, t));
    toes.forEach((one, i) => { const much = ease.back(win(T.logo + 0.08 + i * 0.05, T.logo + 0.2 + i * 0.05, t)); size(one, much); });
    size(rule, ease.back(win(T.logo, T.logo + 0.18, t)));
    size(begin, ease.back(win(T.logo - 0.04, T.logo + 0.14, t)));
  };
}
