/** The ways between the steps, the footprints on them, and the signs at the fork. */
import { BufferGeometry, Color, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, Quaternion, Vector3, type Object3D } from 'three';
import { ease, win } from '../../film/math.ts';
import { put } from '../../film/things.ts';
import { feet } from '../../film/foot.ts';
import { FAR, LONG, builtAt, heads, laid, on, over, traced, type Trails, type Way } from '../plan.ts';
import { T } from '../script.ts';
import { CREAM, paint, poly, sheet, size, stick, words, type Act } from './cut.ts';

const UP = new Vector3(0, 1, 0);
const S = FAR.standard;
/** A strip of paper along a way, or one in short pieces. It can be rolled out. */
export function strip(to: Object3D, way: Way, from: number, until: number, wide: number, y: number, color: string, pieces = false) {
  const bits = Math.ceil((until - from) / 0.6);
  const [spots, faces]: [number[], number[]] = [[], []];
  const at = new Vector3();
  for (let i = 0; i <= bits; i++) {
    const far = from + ((until - from) * i) / bits;
    on(way, far, at);
    const turn = heads(way, far);
    const [x, z] = [(Math.cos(turn) * wide) / 2, (-Math.sin(turn) * wide) / 2];
    spots.push(at.x - x, y, at.z - z, at.x + x, y, at.z + z);
    if (i && !(pieces && i % 4 > 1)) { const n = i * 2; faces.push(n - 2, n - 1, n, n, n - 1, n + 1); }
  }
  const shape = new BufferGeometry();
  shape.setAttribute('position', new Float32BufferAttribute(spots, 3));
  shape.setIndex(faces);
  shape.computeVertexNormals();
  const mesh = put(to, new Mesh(shape, paint(color)));
  mesh.receiveShadow = true;
  return (much: number) => { mesh.visible = much > 0.001; shape.setDrawRange(0, Math.round((faces.length / 6) * Math.min(1, much)) * 6); };
}
export function road(to: Object3D): Act {
  const fork = S.pick + 3;
  const parts = ([['standard', 2, fork], ['standard', fork, LONG.standard], ['express', fork, LONG.express]] as const).map(([way, from, until]) => ({
    way, from, until, roll: [strip(to, way, from, until, 4, 0.03, '#d9822f'), strip(to, way, from, until, 3.5, 0.05, CREAM), strip(to, way, from, until, 0.16, 0.07, '#f0b56a', true)],
  }));
  return (t) => { for (const { way, from, until, roll } of parts) for (const one of roll) one(win(from, until, laid(way, t))); };
}

const [EMBER, GREEN, GONE] = [new Color('#b8430f'), new Color('#0f9f5b'), new Color('#e9b98f')];
/** One print for each step of a foot. When the walk back passes, each one hops, turns round and gets green. */
export function prints(to: Object3D): (now: Trails) => void {
  const each = 1.25;
  const shapes = feet();
  const flat = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
  const sets = (['standard', 'express'] as const).flatMap((way) => shapes.map((shape, k) => {
    const spots = Array.from({ length: Math.floor((LONG[way] - 1) / each) }, (_, i) => 1 + i * each).filter((_, i) => i % 2 === k).map((far) => {
      const turn = heads(way, far);
      return { far, turn, at: on(way, far).add(new Vector3(k ? 0.52 : -0.52, 0.09, 0).applyAxisAngle(UP, turn)) };
    });
    const mesh = put(to, new InstancedMesh(shape, new MeshLambertMaterial(), spots.length));
    mesh.setColorAt(0, EMBER);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    return { way, mesh, spots };
  }));
  const [at, how, one, matrix, color] = [new Vector3(), new Quaternion(), new Vector3(1.35, 1.35, 1), new Matrix4(), new Color()];
  return (trails) => {
    for (const { way, mesh, spots } of sets) {
      const { from, until, back, gone = 0 } = trails[way] ?? { from: 0, until: 0 };
      let n = 0;
      for (const spot of spots) {
        if (spot.far < from || spot.far >= until) continue;
        const much = back === undefined ? 0 : win(-0.6, 2, spot.far - back);
        const turned = ease.inOut(much);
        at.copy(spot.at).y += Math.sin(Math.PI * turned) * 1.1;
        mesh.setMatrixAt(n, matrix.compose(at, how.setFromAxisAngle(UP, spot.turn + turned * Math.PI).multiply(flat), one));
        mesh.setColorAt(n++, color.lerpColors(EMBER, GREEN, much).lerp(GONE, gone));
      }
      [mesh.count, mesh.visible] = [n, n > 0];
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
    }
  };
}

/** The feet that walk back from the answer. They run on the road, jump onto each box that belongs to the answer, and leave out the others. */
export function backwards(to: Object3D): Act {
  const long = 4.4; // from one print of a foot to its next one
  const pair = feet().map((shape) => {
    const foot = put(to, new Group());
    const paper = put(foot, new Mesh(shape, [paint('#1fc47a'), paint('#fff8e6')]));
    paper.rotation.x = -Math.PI / 2;
    paper.castShadow = true;
    paper.scale.set(3.4, 3.4, 9);
    return foot;
  });
  const spot = new Vector3();
  return (t) => {
    const far = traced(t);
    const { y, flies } = over(far);
    const there = ease.back(win(T.trace, T.trace + 0.1, t)) * (1 - win(T.again - 0.12, T.again, t));
    pair.forEach((foot, k) => {
      size(foot, there);
      if (!foot.visible) return;
      // each foot stands still while the other one goes on. In a jump they are side by side
      const step = far / long + k / 2;
      const u = step - Math.floor(step);
      const swing = win(0.22, 0.78, u);
      const ahead = (Math.floor(step) + ease.inOut(swing) - step) * long * (1 - flies);
      const turn = heads('standard', far);
      on('standard', far + ahead, foot.position);
      foot.position.add(spot.set(k ? 0.78 : -0.78, 0, 0).applyAxisAngle(UP, turn));
      foot.position.y = y + 0.1 + Math.sin(Math.PI * swing) * 0.9 * (1 - flies);
      // the toes point to where it goes: back to the beginning
      foot.rotation.set(0, turn + Math.PI, 0);
      foot.rotateX(flies * 0.35 - Math.sin(Math.PI * 2 * swing) * 0.3 * (1 - flies));
    });
  };
}

/** What stands at the fork: a post with the two ways, and a bar in front of the one that is not taken. */
export function fork(to: Object3D): Act {
  const post = put(to, new Group(), [0.7, 0, -13.6]);
  stick(post, 6.6, [0, 0, 0], 0.13);
  const arm = (side: -1 | 1, y: number, title: string, text: string, color: string) => {
    const one = put(post, new Group(), [side * 2.3, y, 0.12]);
    sheet(one, poly([[-side * 2.4, -0.72], [side * 1.9, -0.72], [side * 2.75, 0], [side * 1.9, 0.72], [-side * 2.4, 0.72]]), color);
    words(one, title, 0.66, [-side * 0.05, 0.24, 0.02]);
    words(one, text, 0.4, [-side * 0.05, -0.38, 0.02], { mono: true });
    return one;
  };
  arm(-1, 5.7, 'Express', 'premium', KIND);
  arm(1, 4.1, 'Standard', 'if not', KIND);
  const bars = ([['express', S.pick + 9], ['standard', S.pick + 9]] as const).map(([way, far]) => {
    const at = on(way, far);
    const one = put(to, new Group(), [at.x, 0, at.z]);
    one.rotation.y = heads(way, far);
    stick(one, 1.9, [-2.2, 0, 0], 0.12);
    const bar = put(one, new Group(), [-2.2, 1.6, 0.1]);
    sheet(bar, poly([[-0.25, -0.3], [4.65, -0.3], [4.65, 0.3], [-0.25, 0.3]]), '#e0424a');
    for (let i = 0; i < 4; i++) sheet(bar, poly([[0.3 + i * 1.15, -0.3], [0.8 + i * 1.15, -0.3], [1.1 + i * 1.15, 0.3], [0.6 + i * 1.15, 0.3]]), CREAM, [0, 0, 0.03], { thick: 0.03, shadow: false });
    return { one, bar };
  });
  return (t) => {
    const there = t < T.back ? 1 - win(T.folds + 0.15, T.folds + 0.3, t) : ease.back(win(builtAt('pick') + 0.06, builtAt('pick') + 0.2, t)) * (1 - win(T.shuts, T.shuts + 0.12, t));
    size(post, there);
    const second = ease.inOut(win(T.again - 0.05, T.again + 0.08, t));
    bars.forEach(({ one, bar }, i) => {
      size(one, there);
      const shut = i ? second : t < T.again - 0.1 ? 1 : 1 - second;
      bar.rotation.z = (1 - shut) * 1.35;
    });
  };
}
const KIND = '#cfe3ff';
