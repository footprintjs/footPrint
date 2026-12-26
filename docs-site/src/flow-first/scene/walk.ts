/** The two runs: two feet nobody is seen on, the prints they leave, and the way of each print to its place in the sky. */
import { Vector3, type CanvasTexture, type Scene } from 'three';
import type { Run } from '../../order/record.ts';
import { colour, feet, glow, solid } from '../../film/look.ts';
import { clamp, ease, lerp, rng, win } from '../../film/math.ts';
import { TRAILS, backAt, placeOf, walked, type Step, type Which } from '../plan.ts';
import { T, type Runs } from '../script.ts';
import { SOLE, STAR, TOES, inSky } from './sky.ts';
import { light, type Act } from './stage.ts';

const LANE = 0.46;
/** Where a foot stands: on a box or on the table, a little left or right of the way. */
function stand({ x, z, turn }: Step, n: number): Vector3 {
  const on = [0, 1, 2, 3, 4, 5, 6].map(placeOf).some((box) => Math.abs(x - box.x) < 1.62 && Math.abs(z - box.z) < 1.05);
  const side = n % 2 ? 0.2 : -0.2;
  return new Vector3(x + Math.sin(turn) * (LANE + side), on ? 0.46 : 0.02, z + Math.cos(turn) * (LANE + side));
}

export function walker(to: Scene, dot: CanvasTexture, runs: Runs): Act {
  const acts = [run(to, dot, 'before', runs.before), run(to, dot, 'after', runs.after)];
  return (t, clock) => {
    for (const act of acts) act(t, clock);
  };
}

function run(to: Scene, dot: CanvasTexture, which: Which, { why, steps }: Run): Act {
  const first = which === 'before';
  const [from, until, gone] = first ? [T.walk, T.stood, T.fix] : [T.rerun, T.redone, Infinity];
  const onWay = new Set(why.flatMap(({ from: effect, to: cause }) => [effect, cause]));
  const skipped = steps.flatMap(({ id }, box) => (onWay.has(id) ? [] : [placeOf(box).x]));
  const shapes = feet();
  const foot = (n: number, size: number, lit: number) => {
    const material = glow('print', lit);
    const mesh = solid(to, shapes[n % 2 ? 1 : 0], material, [0, 0, 0], false);
    mesh.scale.setScalar(size);
    return { mesh, material };
  };
  const face = (n: number) => [-Math.PI / 2, -Math.PI / 2 + TRAILS[which][n]!.turn, 0, 'YXZ'] as const;
  const ends = [...SOLE, ...TOES].map(inSky);
  const prints = TRAILS[which].map((step, n) => {
    const print = foot(n, 0.78, 0.35);
    print.mesh.rotation.set(...face(n));
    const star = first ? undefined : light(dot, 'gold'); // only the last run rises to the sky
    if (star) to.add(star);
    return { ...print, star, at: stand(step, n), end: ends[n], late: rng(n + 3)(), skip: skipped.some((x) => Math.abs(step.x - x) < 1.8) };
  });
  const last = prints.length - 1;
  const walking = [foot(0, 0.95, 1), foot(1, 0.95, 1)] as const;
  const halo = light(dot, 'gold');
  halo.material.depthTest = false; // or the table would cut it off in a straight line
  to.add(halo);

  return (t, clock) => {
    const q = walked(which, t);
    const step = Math.min(last - 1, Math.floor(q));
    const u = q - step;
    const here = win(from - 0.1, from + 0.1, t) * (1 - win(until + 0.5, until + 0.9, t));
    const [stands, swings] = step % 2 ? [walking[1], walking[0]] : [walking[0], walking[1]];
    stands.mesh.position.copy(prints[step]!.at);
    stands.mesh.rotation.set(...face(step));
    swings.mesh.position.lerpVectors(prints[Math.max(0, step - 1)]!.at, prints[step + 1]!.at, ease.inOut(u));
    swings.mesh.position.y += Math.sin(Math.PI * u) * 0.6;
    swings.mesh.rotation.set(...face(step + 1));
    for (const { mesh, material } of walking) {
      mesh.visible = here > 0.01;
      material.opacity = here;
    }
    halo.visible = here > 0.01;
    halo.position.copy(stands.mesh.position).lerp(swings.mesh.position, 0.5);
    halo.scale.setScalar(5.5);
    halo.material.opacity = here * 0.5;

    prints.forEach(({ mesh, material, at, star, end, late, skip }, n) => {
      const came = clamp((q - n) * 4 + 1) * win(from, from + 0.1, t) * (1 - win(gone, gone + 0.5, t));
      const fly = first ? 0 : win(T.rise + late * 0.7, T.rise + 2.5 + late * 0.8, t);
      const back = first ? win(backAt(at.x) - 0.06, backAt(at.x) + 0.1, t) * (at.x > -0.8 ? 1 : 0) : 0;
      const [green, quiet] = skip ? [0, back] : [back, 0]; // the walk back does not read this step
      const much = came * (1 - win(0, 0.25, fly));
      mesh.visible = much > 0.01;
      mesh.position.copy(at);
      mesh.position.y += fly * 6;
      material.opacity = much * (1 - quiet * 0.7);
      material.color.lerpColors(colour.print, colour.green, green);
      material.emissive = material.color;
      material.emissiveIntensity = 0.35 + green * 0.4 + fly * 2;
      if (!star) return;
      // from here it is a light. Those that find no place in the foot go out on the way
      const lit = win(0.02, 0.2, fly) * (end ? 1 : 1 - win(0.5, 0.9, fly));
      star.visible = lit > 0.01;
      if (!star.visible) return;
      const v = ease.inOut(fly);
      star.position.lerpVectors(at, end ?? STAR, v);
      star.position.y += Math.sin(Math.PI * v) * (1.5 + late * 4);
      const toe = n >= SOLE.length;
      star.scale.setScalar(lerp(1.6, toe ? 7.6 : 4.4, v) * (1 + Math.sin(clock * 2.1 + late * 20) * 0.1));
      star.material.color.copy(colour.gold).lerp(colour.green, toe ? 0 : v * 0.9);
      star.material.opacity = lit;
    });
  };
}
