/** Rings of real metal that hold two pieces of paper together, and the eyelets they go through. */
import { CircleGeometry, Group, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Quaternion, TorusGeometry, Vector3 } from 'three';

type At = readonly [x: number, y: number];
export interface Joint { readonly from: At; readonly to: At; /** How large it is now, from 0 to 1. */ readonly s: number }

export function rings(most: number) {
  const brass = new MeshStandardMaterial({ color: '#e0a648', metalness: 1, roughness: 0.24, envMapIntensity: 2.2 });
  const all = new Group();
  const make = (shape: TorusGeometry | CircleGeometry, material: MeshStandardMaterial | MeshBasicMaterial, count: number) => { const one = new InstancedMesh(shape, material, count); one.castShadow = one.receiveShadow = true; one.frustumCulled = false; all.add(one); return one; };
  const [ring, eyelet, hole] = [make(new TorusGeometry(1, 0.13, 14, 48), brass, most), make(new TorusGeometry(1, 0.42, 10, 28), brass, most * 2), make(new CircleGeometry(1, 24), new MeshBasicMaterial({ color: '#0d2442' }), most * 2)];
  hole.castShadow = false;
  const [m, q, lean, at, big, along, face] = [new Matrix4(), new Quaternion(), new Quaternion(), new Vector3(), new Vector3(), new Vector3(1, 0, 0), new Vector3(0, 0, 1)];
  /** `middle` turns a place of the window into one of the picture. */
  const set = (joints: readonly Joint[], middle: (at: At) => At) => {
    ring.count = joints.length;
    eyelet.count = hole.count = joints.length * 2;
    joints.forEach(({ from, to, s }, i) => {
      const [[ax, ay], [bx, by]] = [middle(from), middle(to)];
      const far = Math.max(4, Math.hypot(bx - ax, by - ay));
      // the ring stands across the paper, and we see it a little from the side
      q.setFromAxisAngle(face, Math.atan2(by - ay, bx - ax)).multiply(lean.setFromAxisAngle(along, 1.02));
      ring.setMatrixAt(i, m.compose(at.set((ax + bx) / 2, (ay + by) / 2, 0), q, big.setScalar((far / 2) * s)));
      [[ax, ay], [bx, by]].forEach(([x, y], k) => {
        const r = Math.min(4.6, far * 0.2) * s;
        q.identity();
        eyelet.setMatrixAt(i * 2 + k, m.compose(at.set(x!, y!, 0.6), q, big.set(r, r, r * 0.5)));
        hole.setMatrixAt(i * 2 + k, m.compose(at.set(x!, y!, 0.5), q, big.set(r, r, 1)));
      });
    });
    for (const one of [ring, eyelet, hole]) one.instanceMatrix.needsUpdate = true;
  };
  return { all, set };
}
