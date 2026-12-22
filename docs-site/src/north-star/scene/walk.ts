/** The run: two feet nobody is seen on, the prints they leave, and the way of each print to its place in the sky. */
import { Vector3, type CanvasTexture, type Scene } from 'three';
import { colour, feet, glow, solid } from '../../film/look.ts';
import type { Run } from '../../order/record.ts';
import { clamp, ease, lerp, rng, through, win } from '../../film/math.ts';
import { backAt, placeOf } from '../plan.ts';
import { T } from '../script.ts';
import { SOLE, STAR, TOES, inSky } from './sky.ts';
import { light, type Act } from './stage.ts';

const STEPS = 26; // one to the way in, then four for each box
const STRIDE = 1.05;
const LANE = 0.46;
/** How many steps the run has taken. It walks on without a stop. */
const walked = (t: number) => through([[T.walk, 0], [T.stood, STEPS - 1]], t);
const stepX = (n: number) => -5 * STRIDE + n * STRIDE;

export function walker(to: Scene, dot: CanvasTexture, run: Run): Act {
  const onWay = new Set(run.why.flatMap(({ from, to: cause }) => [from, cause]));
  const skipped = run.steps.flatMap(({ id }, box) => (onWay.has(id) ? [] : [placeOf(box).x]));
  const shapes = feet();
  const lie = (n: number) => new Vector3(stepX(n), n > 3 && Math.abs(((stepX(n) + 2.1) % 4.2) - 2.1) < 1.62 ? 0.46 : 0.02, LANE + (n % 2 ? 0.2 : -0.2));
  const make = (n: number, size: number, lit: number) => {
    const material = glow('gold', lit);
    const mesh = solid(to, shapes[n % 2 ? 1 : 0], material, [0, 0, 0], false);
    mesh.rotation.set(-Math.PI / 2, -Math.PI / 2, 0, 'YXZ');
    mesh.scale.setScalar(size);
    return { mesh, material };
  };
  const ends = [...SOLE, ...TOES].map(inSky);
  const prints = Array.from({ length: STEPS }, (_, n) => ({ ...make(n, 0.78, 0.35), from: lie(n), star: light(dot, 'gold'), end: ends[n], late: rng(n + 3)(), skip: skipped.some((x) => Math.abs(stepX(n) - x) < 1.8) }));
  for (const { star } of prints) to.add(star);
  const walking = [make(0, 0.95, 1), make(1, 0.95, 1)] as const;
  const halo = light(dot, 'gold');
  halo.material.depthTest = false; // or the table would cut it off in a straight line
  to.add(halo);

  return (t, clock) => {
    const q = walked(t);
    const step = Math.min(STEPS - 2, Math.floor(q));
    const u = q - step;
    const here = win(T.walk - 0.1, T.walk + 0.1, t) * (1 - win(T.back - 0.4, T.back, t));
    const [stands, swings] = step % 2 ? [walking[1], walking[0]] : [walking[0], walking[1]];
    stands.mesh.position.copy(lie(step));
    swings.mesh.position.lerpVectors(step ? lie(step - 1) : lie(1), lie(step + 1), ease.inOut(u));
    swings.mesh.position.y += Math.sin(Math.PI * u) * 0.6;
    for (const { mesh, material } of walking) {
      mesh.visible = here > 0.01;
      material.opacity = here;
    }
    halo.visible = here > 0.01;
    halo.position.copy(stands.mesh.position).lerp(swings.mesh.position, 0.5);
    halo.scale.setScalar(5.5);
    halo.material.opacity = here * 0.5;

    prints.forEach(({ mesh, material, from, star, end, late, skip }, n) => {
      const came = clamp((q - n) * 4 + 1) * win(T.walk, T.walk + 0.1, t);
      const fly = win(T.rise + late * 0.7, T.rise + 2.5 + late * 0.8, t);
      const back = win(backAt(from.x) - 0.06, backAt(from.x) + 0.1, t) * (from.x > -0.8 ? 1 : 0);
      const [green, quiet] = skip ? [0, back * (1 - win(0, 0.1, fly))] : [back, 0]; // the walk back does not read this step
      const much = came * (1 - win(0, 0.25, fly));
      mesh.visible = much > 0.01;
      mesh.position.copy(from);
      mesh.position.y += fly * 6;
      material.opacity = much * (1 - quiet * 0.7);
      material.color.lerpColors(colour.gold, colour.green, green);
      material.emissive = material.color;
      material.emissiveIntensity = 0.35 + green * 0.4 + fly * 2;
      // from here it is a light. Those that find no place in the foot go out on the way
      const lit = win(0.02, 0.2, fly) * (end ? 1 : 1 - win(0.5, 0.9, fly));
      star.visible = lit > 0.01;
      if (!star.visible) return;
      const v = ease.inOut(fly);
      star.position.lerpVectors(from, end ?? STAR, v);
      star.position.y += Math.sin(Math.PI * v) * (1.5 + late * 4);
      const toe = n >= SOLE.length;
      star.scale.setScalar(lerp(1.6, toe ? 7.6 : 4.4, v) * (1 + Math.sin(clock * 2.1 + late * 20) * 0.1));
      star.material.color.copy(colour.green).lerp(colour.gold, toe ? v : 0.12);
      star.material.opacity = lit;
    });
  };
}
