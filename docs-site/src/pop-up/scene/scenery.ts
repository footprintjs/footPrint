/** The far edge of the sheet: hills, houses, clouds on strings and a sun, all of paper. They stand up with the steps. */
import { Group, Shape, type Object3D } from 'three';
import { ease, win } from '../../film/math.ts';
import { put } from '../../film/things.ts';
import { SHEET } from '../plan.ts';
import { T } from '../script.ts';
import { disc, oblong, poly, sheet, size, stick, type Act } from './cut.ts';

const EDGE = SHEET.z - SHEET.long / 2;
function hill(points: readonly (readonly [number, number])[]) {
  const shape = new Shape().moveTo(-SHEET.wide / 2, 0).lineTo(-SHEET.wide / 2, points[0]![1]);
  points.forEach(([x, y], i) => { const next = points[i + 1]; if (next) shape.quadraticCurveTo(x, y, (x + next[0]) / 2, (y + next[1]) / 2); else shape.quadraticCurveTo(x, y, SHEET.wide / 2, y * 0.8); });
  return shape.lineTo(SHEET.wide / 2, 0).closePath();
}
function cloud(to: Object3D, x: number, y: number, z: number, big: number) {
  const one = put(to, new Group(), [x, y, z]);
  const shape = new Shape().moveTo(-3, -0.9).lineTo(3, -0.9).absarc(3, 0, 0.9, -Math.PI / 2, Math.PI * 0.6, false).absarc(1.3, 1, 1.35, 0, Math.PI, false).absarc(-1.2, 0.7, 1.1, Math.PI * 0.2, Math.PI, false).absarc(-3, 0, 0.9, Math.PI * 0.6, Math.PI * 1.5, false);
  sheet(one, shape, '#ffffff', [0, 0, 0], { thick: 0.2, edge: '#e8dfc6' });
  stick(one, 40, [-0.4, 1.6, -0.1], 0.03, '#8a7350');
  one.scale.setScalar(big);
  return one;
}
export function scenery(to: Object3D): Act {
  const far = [
    { z: EDGE + 0.6, color: '#7cc7a0', points: [[-30, 7], [-18, 13], [-4, 8], [9, 14], [22, 9], [32, 12]] },
    { z: EDGE + 2.4, color: '#f7b84f', points: [[-30, 9], [-20, 5.5], [-8, 9], [6, 4.5], [18, 9.5], [30, 6]] },
    { z: EDGE + 4.2, color: '#ff8f4a', points: [[-30, 3.4], [-16, 6.4], [-2, 2.4], [12, 5.4], [26, 2.6]] },
  ].map(({ z, color, points }) => { const hinge = put(to, new Group(), [0, 0, z]); sheet(hinge, hill(points as [number, number][]), color, [0, 0, 0], { thick: 0.2 }); return hinge; });
  // the home of the customer, and its neighbours
  const town = ([[-10.5, 5, 4.6, '#fff1cf', '#c8553d'], [9.5, 6, 5.4, '#cfe3ff', '#3f84ee'], [-20, 4.4, 4, '#d9f7e3', '#2fb56c'], [19.5, 4.6, 4.2, '#ffe0c2', '#f98a2b']] as const).map(([x, w, h, wall, top]) => {
    const hinge = put(to, new Group(), [x, 0, EDGE + 6.2]);
    sheet(hinge, oblong(w, h, 0.1, h / 2), wall);
    sheet(hinge, poly([[-w / 2 - 0.6, h - 0.1], [w / 2 + 0.6, h - 0.1], [0, h + 2.6]]), top, [0, 0, 0.12]);
    sheet(hinge, oblong(w * 0.24, h * 0.5, 0.08, h * 0.25), top, [w * 0.18, 0, 0.1], { thick: 0.08 });
    sheet(hinge, oblong(w * 0.26, h * 0.26, 0.06, h * 0.56), '#ffd34d', [-w * 0.2, 0, 0.1], { thick: 0.08 });
    return hinge;
  });
  const sky = put(to, new Group());
  const sun = put(sky, new Group(), [-15, 23, EDGE - 4]);
  const rays = put(sun, new Group(), [0, 0, -0.2]);
  sheet(rays, poly(Array.from({ length: 28 }, (_, i) => { const r = i % 2 ? 4.4 : 6.2; const a = (i / 28) * Math.PI * 2; return [Math.cos(a) * r, Math.sin(a) * r] as const; })), '#ffb21f', [0, 0, 0], { thick: 0.2 });
  sheet(sun, disc(3.9), '#ffd34d', [0, 0, 0.1], { thick: 0.2 });
  const clouds = ([[14, 24, EDGE - 3, 1.35], [-2, 18.5, EDGE - 1.5, 0.95], [25, 16.5, EDGE - 2, 0.8], [-27, 15.5, EDGE - 1, 0.9]] as const).map(([x, y, z, big]) => ({ x, one: cloud(sky, x, y, z, big) }));
  return (t, clock) => {
    const up = (late: number) => (t < T.back ? 1 - ease.inOut(win(T.folds + late, T.folds + late + 0.26, t)) : ease.back(win(T.filled - 0.4 + late, T.filled - 0.1 + late, t)) * (1 - ease.inOut(win(T.shuts + late * 0.4, T.shuts + late * 0.4 + 0.22, t))));
    far.forEach((hinge, i) => { const much = up(0.18 - i * 0.05); hinge.visible = much > 0.01; hinge.rotation.x = (much - 1) * Math.PI * 0.5; });
    town.forEach((hinge, i) => { const much = up(0.1 + i * 0.04); hinge.visible = much > 0.01; hinge.rotation.x = (much - 1) * Math.PI * 0.5; });
    size(sky, up(0.1) > 0.01 ? 1 : 0);
    sky.position.y = (1 - up(0.1)) * 46; // the strings pull them up
    rays.rotation.z = clock * 0.06;
    clouds.forEach(({ x, one }, i) => { one.rotation.z = Math.sin(clock * 0.6 + i * 2) * 0.035; one.position.x = x + Math.sin(clock * 0.3 + i) * 0.16; });
  };
}
