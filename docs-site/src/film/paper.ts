import { BufferGeometry, Float32BufferAttribute, LineBasicMaterial, LineSegments, Mesh, PlaneGeometry, ShadowMaterial, type Object3D } from 'three';
import { colour } from './look.ts';

/** Lines on the table, as on drawing paper. They thin out towards the edge. */
export function paper(to: Object3D, mid = 9.5) {
  const [spots, tints]: [number[], number[]] = [[], []];
  const far = 44;
  const line = (x0: number, z0: number, x1: number, z1: number, much: number) => {
    const bits = 24;
    for (let i = 0; i < bits; i++) {
      for (const u of [i / bits, (i + 1) / bits]) {
        const [x, z] = [x0 + (x1 - x0) * u, z0 + (z1 - z0) * u];
        spots.push(x, 0, z);
        tints.push(1, 1, 1, much * Math.max(0, 1 - Math.hypot(x - mid, z * 1.25) / far) ** 1.6);
      }
    }
  };
  for (let n = -44; n <= 44; n += 1.05) {
    const much = Math.round(n / 1.05) % 4 ? 0.3 : 0.75;
    line(mid + n, -40, mid + n, 40, much);
    line(mid - 44, n, mid + 44, n, much);
  }
  const shape = new BufferGeometry();
  shape.setAttribute('position', new Float32BufferAttribute(spots, 3));
  shape.setAttribute('color', new Float32BufferAttribute(tints, 4));
  const material = new LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false });
  to.add(new LineSegments(shape, material));
  const shade = new ShadowMaterial({ opacity: 0.4 });
  const ground = new Mesh(new PlaneGeometry(140, 140), shade);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.01;
  ground.receiveShadow = true;
  to.add(ground);
  return (day: boolean) => {
    material.color.copy(colour.grid);
    shade.color.copy(colour.shade);
    shade.opacity = day ? 0.16 : 0.5;
  };
}
