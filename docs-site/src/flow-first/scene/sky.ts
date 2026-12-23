/** The end of the film: the footprints as stars, in the shape of a foot, and one bright star above it. */
import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, Points, PointsMaterial, Vector3, type CanvasTexture, type Mesh, type Scene, type TubeGeometry } from 'three';
import { glow, solid, tube } from '../../film/look.ts';
import { ease, rng, win } from '../../film/math.ts';
import { T } from '../script.ts';
import { light, type Act } from './stage.ts';

/** The sky's foot: its sole as a ring of stars, then five toes, big toe first. In its own units, one foot long. */
export const SOLE: readonly (readonly [number, number])[] = [[-0.02, -0.5], [-0.14, -0.45], [-0.18, -0.32], [-0.17, -0.16], [-0.17, -0.02], [-0.23, 0.09], [-0.24, 0.21], [-0.14, 0.31], [0.02, 0.335], [0.15, 0.3], [0.225, 0.19], [0.2, 0.05], [0.14, -0.08], [0.12, -0.22], [0.115, -0.36], [0.07, -0.46]];
export const TOES: readonly (readonly [number, number])[] = [[0.18, 0.46], [0.045, 0.52], [-0.08, 0.5], [-0.185, 0.44], [-0.275, 0.35]];
const SKY = { x: 13, y: 46, z: -62, size: 36 } as const;
export const inSky = ([x, y]: readonly [number, number]) => new Vector3(SKY.x + x * SKY.size, SKY.y + y * SKY.size, SKY.z);
export const STAR = new Vector3(SKY.x + 0.4 * SKY.size, SKY.y + 0.68 * SKY.size, SKY.z);

/** The night sky, the lines of the foot, and the star above it. */
export function sky(to: Scene, dot: CanvasTexture, cross: CanvasTexture): Act {
  const random = rng(5);
  const far = [[1100, 1.1], [260, 2.1]].map(([count, size]) => {
    const spots = Array.from({ length: count! }, () => [(random() - 0.5) * 260 + SKY.x, 4 + random() ** 1.2 * 125, SKY.z - 25 - random() * 40]);
    const shape = new BufferGeometry();
    shape.setAttribute('position', new Float32BufferAttribute(spots.flat(), 3));
    const points = new Points(shape, new PointsMaterial({ map: dot, color: '#dbe5ff', size: size!, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false }));
    to.add(points);
    return points;
  });
  const dawn = light(dot, 'line');
  dawn.position.set(SKY.x, -6, SKY.z - 8);
  dawn.scale.set(240, 60, 1);
  to.add(dawn);

  const joined = (points: readonly Vector3[], role: 'green' | 'gold' | 'line', from: number, until: number) => points.slice(1).map((point, i) => {
    const before = points[i]!;
    const material = glow(role, 0.8);
    const line = solid(to, tube([before.toArray(), before.clone().lerp(point, 0.5).toArray(), point.toArray()], 0.09, 12), material, [0, 0, 0], false) as Mesh<TubeGeometry>;
    const step = (until - from) / (points.length - 1);
    return { line, material, from: from + i * step, until: from + (i + 1) * step };
  });
  const sole = SOLE.map(inSky);
  const toes = TOES.map(inSky);
  // each toe is joined to the sole, and the big toe to the star
  const lines = [
    ...joined([...sole, sole[0]!], 'green', T.stars - 0.4, T.stars + 1.1),
    ...toes.flatMap((toe, i) => joined([sole[[9, 8, 8, 7, 6][i]!]!, toe], 'gold', T.stars + 0.9 + i * 0.1, T.stars + 1.2 + i * 0.1)),
    ...joined([toes[0]!, STAR], 'line', T.stars + 1.4, T.stars + 2),
  ];
  const star = light(cross, 'words');
  const halo = light(dot, 'gold');
  for (const one of [star, halo]) {
    one.position.copy(STAR);
    to.add(one);
  }
  return (t, clock) => {
    const night = win(T.rise, T.rise + 1.6, t);
    far.forEach((points, i) => {
      points.visible = night > 0.01;
      points.material.opacity = night * (0.75 + Math.sin(clock * 0.9 + i * 2) * 0.15);
    });
    dawn.visible = night > 0.01;
    dawn.material.opacity = night * 0.5;
    for (const { line, material, from, until } of lines) {
      const drawn = win(from, until, t);
      line.visible = drawn > 0.01;
      line.geometry.setDrawRange(0, Math.ceil(12 * drawn) * 48);
      material.opacity = 0.75;
    }
    const born = ease.back(win(T.stars + 1.7, T.stars + 2.6, t));
    for (const [one, size, strong] of [[star, 21, 1], [halo, 17, 0.55]] as const) {
      one.visible = born > 0.01;
      one.scale.setScalar(Math.max(0.001, size * born * (1 + Math.sin(clock * 1.6) * 0.06)));
      one.material.opacity = strong;
    }
  };
}
