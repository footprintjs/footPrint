/** The run itself: someone unseen, walking the chart. Only the feet show, and the prints that stay. */
import { Group, Vector3, type Mesh } from 'three';
import { AT, PLACE, TIMES, standing } from '../script.ts';
import { clamp, ease, lerp, through, win } from '../../film/math.ts';
import { feet } from '../../film/foot.ts';
import { put, solid } from '../../film/things.ts';
import { colour, glow, patch, type Matter } from './look.ts';

/** Where people walk on a box: a little to the front, under its name. */
export const LANE = 0.46;
const TOP = 0.45;
/** Four steps from the middle of one box to the middle of the next, so that a step ends with both feet on the box. */
const STRIDE = 1.05;
const START = -5 * STRIDE;
/** How many steps it takes to each box. */
const STAND = { add: 5, tier: 9, note: 13, pick: 17, express: 21, day: 25 } as const;
const PACE: readonly (readonly number[])[] = [
  [1.45, 0], [TIMES.add!.on, STAND.add], [4.14, STAND.add], [TIMES.tier!.on, STAND.tier], [5.18, STAND.tier], [TIMES.note!.on, STAND.note], [6.08, STAND.note],
  [TIMES.pick!.on, STAND.pick], [6.76, STAND.pick], [TIMES.express!.on, STAND.express], [7.36, STAND.express], [TIMES.day!.on, STAND.day],
];

/** The lane goes straight on, and round over the Express box. */
const laneAt = (x: number) => LANE + PLACE.express![1] * (ease.inOut(win(14, 15.8, x)) - ease.inOut(win(17.8, 19.6, x)));
function place(steps: number) {
  const x = START + steps * STRIDE;
  return { x, z: laneAt(x), turn: Math.atan2(-0.1, -(laneAt(x + 0.05) - laneAt(x - 0.05))) };
}
const onBox = (x: number, z: number) => Object.values(PLACE).some(([bx, bz]) => Math.abs(x - bx) < 1.62 && Math.abs(z - bz) < 1.1);
/** The print with this number: left and right by turns, on top of the box or on the table. */
function print(n: number) {
  const { x, z, turn } = place(n);
  const side = n % 2 ? 0.2 : -0.2;
  return { at: new Vector3(x + Math.cos(turn) * side, onBox(x, z) ? TOP + 0.01 : 0.02, z - Math.sin(turn) * side), turn };
}
const PRINTS = STAND.day + 1;
/** Who walks over the thank-you note leaves prints there, but the walk back does not follow them. */
const offWay = (x: number) => x > 6.6 && x < 10.2;

export function walk(to: Group) {
  const shapes = feet();
  const one = (n: number, material: Matter, size = 0.78) => {
    const { at, turn } = print(n);
    const spot = put(to, new Group(), [at.x, at.y, at.z]);
    spot.rotation.y = turn;
    const mesh = solid(spot, shapes[n % 2 ? 1 : 0], material, [0, 0, 0], false);
    mesh.rotation.x = -Math.PI / 2;
    mesh.scale.setScalar(size);
    return spot;
  };
  const prints = Array.from({ length: PRINTS }, (_, n) => {
    const material = glow('print', 0.35);
    return { n, material, spot: one(n, material), x: print(n).at.x };
  });
  const bright = glow('print', 0.9);
  const walker = [one(0, bright, 0.92), one(1, bright, 0.92)] as const;
  const light = patch('gold', 5);
  light.rotation.x = -Math.PI / 2;
  to.add(light);
  const intro = opening(to, shapes);

  return (at: number, clock: number) => {
    intro(at, clock);
    const q = through(PACE, at);
    const step = Math.floor(q);
    const here = win(1.42, 1.5, at) * (1 - win(AT.end + 0.2, AT.end + 0.4, at));
    walker.forEach((spot) => { spot.visible = here > 0.01; });
    // one foot stands on its print, the other swings from the one before to the one after
    const [stands, swings] = step % 2 ? [walker[1], walker[0]] : [walker[0], walker[1]];
    const ground = print(step);
    stands.position.copy(ground.at);
    stands.rotation.y = ground.turn;
    const [from, next] = [print(Math.max(0, step - 1)), print(step + 1)];
    const u = q - step;
    swings.position.lerpVectors(step ? from.at : next.at, next.at, ease.inOut(u));
    swings.position.y += Math.sin(Math.PI * u) * 0.55;
    swings.rotation.y = lerp(from.turn, next.turn, u);
    bright.opacity = here;
    light.visible = here > 0.01;
    light.position.set((stands.position.x + swings.position.x) / 2, 0.47, (stands.position.z + swings.position.z) / 2);
    light.material.opacity = here * 0.5 * (0.9 + Math.sin(clock * 3) * 0.1);

    // the walk back lights the prints again from the last to the first
    const back = lerp(PRINTS, -1, win(AT.why - 0.72, AT.why - 0.08, at));
    const away = win(AT.back - 0.75, AT.back - 0.5, at);
    const stood = standing(at);
    prints.forEach(({ n, material, spot, x }) => {
      const came = clamp((q - n) * 4 + 1);
      spot.visible = came > 0.01 && at > 1.42;
      const green = n > back && !offWay(x) ? 1 - away : 0;
      const later = n > STAND.tier ? stood : 0;
      const quiet = Math.max(at > AT.why - 0.72 && offWay(x) ? 1 - away : 0, later);
      material.color.lerpColors(colour.print, colour.green, green);
      material.emissive = material.color;
      material.emissiveIntensity = 0.3 + green * 0.4;
      material.opacity = came * (0.92 - quiet * 0.78);
    });
  };
}

/** Before the chart is there: a trail that crosses the empty table by itself, print after print. */
function opening(to: Group, shapes: ReturnType<typeof feet>) {
  const COUNT = 26;
  const trail = Array.from({ length: COUNT }, (_, n) => {
    const material = glow('print', 0.8);
    const u = n / (COUNT - 1);
    const spot = (v: number) => new Vector3(lerp(-7, 26, v), 0.03, 2.6 + Math.sin(v * 5.2) * 2.1);
    const [at, on] = [spot(u), spot(u + 0.01)];
    const turn = Math.atan2(-(on.x - at.x), -(on.z - at.z));
    const side = n % 2 ? 0.34 : -0.34;
    const mesh: Mesh = solid(to, shapes[n % 2 ? 1 : 0], material, [at.x + Math.cos(turn) * side, 0.03, at.z - Math.sin(turn) * side], false);
    mesh.rotation.set(-Math.PI / 2, turn, 0, 'YXZ');
    mesh.scale.setScalar(1.35);
    return { mesh, material };
  });
  return (at: number, clock: number) => {
    const here = 1 - win(0.2, 0.5, at);
    const head = (clock * 3.2 + 9) % (COUNT + 14);
    trail.forEach(({ mesh, material }, n) => {
      const age = head - n;
      const much = age < 0 ? 0 : clamp(age * 2) * (1 - win(12, 20, age));
      material.opacity = much * here;
      mesh.visible = material.opacity > 0.01;
      material.emissiveIntensity = 0.35 + 0.9 * (1 - win(0, 3, age));
    });
  };
}
