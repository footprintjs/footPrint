/** The chart: a box for each step, and stitches between them that the run walks over. */
import { Group, InstancedMesh, Object3D, Vector3, CapsuleGeometry, CatmullRomCurve3 } from 'three';
import type { Run } from '../../order/record.ts';
import { AT, JOINS, PLACE, TIMES, standing } from '../script.ts';
import { ease, win } from '../../film/math.ts';
import { fade, put, solid } from '../../film/things.ts';
import { boxOf, colour, glow, matter, slab, words } from './look.ts';
import { LANE } from './walk.ts';

const HIGH = 0.45;
const NAMES: Readonly<Record<string, string>> = { standard: 'Standard' };
/** When the walk back reaches each step: from the last to the first, one join at a time. */
export const BACK: Readonly<Record<string, number>> = Object.fromEntries(['day', 'express', 'pick', 'tier', 'add'].map((stage, i) => [stage, AT.why - 0.7 + i * 0.14]));

export function chart(to: Group, run: Run) {
  const boxes = Object.entries(PLACE).map(([stage, [x, z]], i) => {
    const step = run.steps.find((one) => one.stage === stage);
    const { role, fork, round } = boxOf(stage);
    const one = put(to, new Group(), [x, 0, z]);
    const face = put(one, new Group(), [0, HIGH, 0]);
    face.rotation.x = -Math.PI / 2;
    const [wide, deep] = fork ? [3.7, 2.2] : [3.05, 2.05];
    const paint = matter(role, { transparent: true });
    solid(face, slab(wide, deep, HIGH - 0.06, { fork, round }), paint);
    // a thin line of light around the foot of the box: it says what the box has been through
    const rim = glow('line', 0.5);
    solid(face, slab(wide + 0.14, deep + 0.14, 0.09, { fork, round: round + 0.06 }), rim, [0, 0, -HIGH + 0.11], false);
    const name = words(face, step?.name ?? NAMES[stage]!, 0.36, [0, 0.42, 0.012], { from: 'middle' });
    // its number, once a run has stood on it
    const tag = put(face, new Group(), [0, deep / 2 + 0.06, 0.12]);
    const id = step && words(tag, step.id, 0.27, [0, 0, 0.02], { role: 'onGold', mono: true, from: 'middle' });
    if (id) solid(tag, slab(id.wide + 0.34, 0.46, 0.12, { round: 0.2 }), glow('gold', 0.25));
    return { stage, i, one, paint, rim, name, tag, times: TIMES[stage] };
  });

  // stitches: short dashes along each join, in the order they are drawn
  const dash = new CapsuleGeometry(0.045, 0.2, 4, 8).rotateX(Math.PI / 2);
  const stitches = JOINS.map(([from, on]) => {
    const [[x0, z0], [x1, z1]] = [PLACE[from]!, PLACE[on]!];
    const half = (stage: string) => (stage === 'pick' ? 1.95 : 1.62);
    const [a, b] = [new Vector3(x0 + half(from), 0.06, z0 + LANE), new Vector3(x1 - half(on), 0.06, z1 + LANE)];
    const curve = new CatmullRomCurve3([a, a.clone().lerp(b, 0.5), b]);
    const count = Math.max(2, Math.round(curve.getLength() / 0.42));
    const mesh = new InstancedMesh(dash, glow('line', 0.55), count);
    to.add(mesh);
    const spots = Array.from({ length: count }, (_, n) => {
      const u = (n + 0.5) / count;
      return { at: curve.getPoint(u), on: curve.getPoint(Math.min(1, u + 0.02)) };
    });
    return { from, on, mesh, spots };
  });
  const dummy = new Object3D();

  return (at: number) => {
    const away = win(AT.back - 0.75, AT.back - 0.5, at);
    for (const { stage, i, one, paint, rim, name, tag, times } of boxes) {
      const up = win(0.3 + i * 0.07, 0.62 + i * 0.07, at);
      one.visible = up > 0.01;
      one.scale.setScalar(Math.max(0.001, ease.back(up)));
      one.position.y = (1 - ease.out(up)) * 2.4;
      const stood = times ? win(times.on - 0.03, times.on + 0.03, at) : 0;
      const green = (BACK[stage] !== undefined ? win(BACK[stage]! - 0.03, BACK[stage]! + 0.03, at) : 0) * (1 - away);
      // what was not taken, and later what did not matter, goes quiet
      const past = stage === 'add' || stage === 'tier' ? 0 : standing(at);
      const quiet = Math.max(past, stage === 'standard' ? win(6.72, 6.85, at) : stage === 'note' ? win(AT.why - 0.6, AT.why - 0.4, at) * (1 - away) : 0);
      rim.color.copy(colour.line).lerp(colour.gold, stood).lerp(colour.green, green);
      rim.emissive = rim.color;
      rim.emissiveIntensity = 0.35 + stood * 0.45 + green * 0.35;
      rim.opacity = 1 - quiet * 0.75;
      paint.opacity = 1 - quiet * 0.55;
      fade(name, 1 - quiet * 0.55);
      const tagged = ease.back(stood) * (1 - past);
      tag.visible = tagged > 0.01;
      tag.scale.setScalar(Math.max(0.001, tagged));
    }
    stitches.forEach(({ from, on, mesh, spots }, i) => {
      const drawn = win(0.55 + i * 0.05, 0.8 + i * 0.05, at);
      const walked = from === 'standard' || on === 'standard' ? 0 : win(TIMES[on]!.on - 0.12, TIMES[on]!.on - 0.02, at);
      const lost = from === 'standard' || on === 'standard' ? win(6.72, 6.85, at) * 0.75 : 0;
      mesh.visible = drawn > 0.01 && walked < 0.99;
      (mesh.material as ReturnType<typeof glow>).opacity = 1 - lost;
      spots.forEach(({ at: spot, on: next }, n) => {
        const much = win(n / spots.length, (n + 1) / spots.length, drawn) * (1 - win(n / spots.length, (n + 1) / spots.length, walked));
        dummy.position.copy(spot);
        dummy.lookAt(next);
        dummy.scale.setScalar(Math.max(0.001, much));
        dummy.updateMatrix();
        mesh.setMatrixAt(n, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    });
  };
}
