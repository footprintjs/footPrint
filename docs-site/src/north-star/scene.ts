/** The home page film in 3D: scraps on a table, a run that leaves footprints, and the footprints as stars. */
import {
  AdditiveBlending, AmbientLight, BufferGeometry, CanvasTexture, DirectionalLight, Float32BufferAttribute, Group, HemisphereLight, Mesh, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, Points, PointsMaterial,
  Scene, Sprite, SpriteMaterial, Vector3, WebGLRenderer, type TubeGeometry,
} from 'three';
import type { Run } from '../order/record.ts';
import { colour, fade, feet, glow, matter, put, slab, solid, tube, wear, words, type V } from '../film/look.ts';
import { clamp, ease, lerp, rng, through, win } from '../film/math.ts';
import { paper } from '../film/paper.ts';
import type { Film } from './play.ts';
import { SCRAPS, T, boxAt } from './script.ts';

const FACING = -0.62;
const STEPS = 26; // one to the way in, then four for each box
const STRIDE = 1.05;
const LANE = 0.46;
type Act = (t: number, clock: number) => void;

/** How many steps the run has taken. It walks on without a stop. */
const walked = (t: number) => through([[T.walk, 0], [T.stood, STEPS - 1]], t);
const stepX = (n: number) => -5 * STRIDE + n * STRIDE;
/** The moment the run stands on a box. */
const reaches = (box: number) => lerp(T.walk, T.stood, 0.13 + box * 0.166);
/** The moment the walk back is at this x again. */
const LAST_X = boxAt(5);
const backAt = (x: number) => lerp(T.back + 0.5, T.found, clamp((LAST_X - x) / LAST_X));

/** The sky's foot: its sole as a ring of stars, then five toes, big toe first. In its own units, one foot long. */
const SOLE: readonly (readonly [number, number])[] = [[-0.02, -0.5], [-0.14, -0.45], [-0.18, -0.32], [-0.17, -0.16], [-0.17, -0.02], [-0.23, 0.09], [-0.24, 0.21], [-0.14, 0.31], [0.02, 0.335], [0.15, 0.3], [0.225, 0.19], [0.2, 0.05], [0.14, -0.08], [0.12, -0.22], [0.115, -0.36], [0.07, -0.46]];
const TOES: readonly (readonly [number, number])[] = [[0.18, 0.46], [0.045, 0.52], [-0.08, 0.5], [-0.185, 0.44], [-0.275, 0.35]];
const SKY = { x: 13, y: 46, z: -62, size: 36 } as const;
const inSky = ([x, y]: readonly [number, number]) => new Vector3(SKY.x + x * SKY.size, SKY.y + y * SKY.size, SKY.z);
const STAR = new Vector3(SKY.x + 0.4 * SKY.size, SKY.y + 0.68 * SKY.size, SKY.z);

/** A soft point of light, or one with four rays. */
function shine(rays: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const pen = canvas.getContext('2d')!;
  const ball = pen.createRadialGradient(128, 128, 0, 128, 128, rays ? 70 : 128);
  for (const [stop, much] of [[0, 1], [0.12, 0.9], [0.3, 0.25], [1, 0]] as const) ball.addColorStop(stop, `rgb(255 255 255 / ${much})`);
  pen.fillStyle = ball;
  pen.fillRect(0, 0, 256, 256);
  if (rays) {
    pen.globalCompositeOperation = 'lighter';
    for (const turn of [0, Math.PI / 2]) {
      pen.setTransform(Math.cos(turn), Math.sin(turn), -Math.sin(turn), Math.cos(turn), 128, 128);
      const ray = pen.createLinearGradient(-128, 0, 128, 0);
      for (const [stop, much] of [[0, 0], [0.5, 1], [1, 0]] as const) ray.addColorStop(stop, `rgb(255 255 255 / ${much})`);
      pen.fillStyle = ray;
      pen.beginPath();
      pen.moveTo(-128, 0);
      pen.quadraticCurveTo(0, -5, 128, 0);
      pen.quadraticCurveTo(0, 5, -128, 0);
      pen.fill();
    }
  }
  return new CanvasTexture(canvas);
}
const light = (map: CanvasTexture, role: 'gold' | 'green' | 'words' | 'line') => new Sprite(new SpriteMaterial({ map, color: colour[role], blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));

export function northStar(canvas: HTMLCanvasElement, run: Run): Film {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene();
  const eye = new PerspectiveCamera(30, 1, 0.5, 400);
  const sun = new DirectionalLight('#fff4e0', 2.3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.normalBias = 0.05;
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 20, bottom: -20, near: 1, far: 80 });
  scene.add(sun, sun.target, new HemisphereLight('#dfe6ff', '#5b4a8a', 1.3), new AmbientLight('#ffffff', 0.45));
  wear(false); // this film is always at night: it ends in the stars
  const table = put(scene, new Group());
  paper(table, 10.5)(false);
  const [dot, cross] = [shine(false), shine(true)];
  const acts: readonly Act[] = [scraps(table), guesses(table), chart(table, run), walker(scene, dot), question(table, run), heaven(scene, dot, cross)];
  let aspect = 1;
  const [at, to] = [new Vector3(), new Vector3()];

  return {
    resize(width, height, density) {
      renderer.setPixelRatio(density);
      renderer.setSize(width, height, false);
      eye.aspect = aspect = width / height;
      // a tall window sees as much of the width as it can
      eye.fov = aspect < 1 ? 46 : 30;
      eye.updateProjectionMatrix();
    },
    draw(t, clock) {
      const keys = aspect < 1 ? PHONE : EYE;
      const [x, y, z, tx, ty, tz] = [1, 2, 3, 4, 5, 6].map((which) => through(keys, t, which)) as [number, number, number, number, number, number];
      at.set(x + Math.sin(clock * 0.22) * 0.35, y + Math.sin(clock * 0.31) * 0.2, z);
      to.set(tx, ty, tz);
      eye.position.copy(at);
      eye.lookAt(to);
      const over = clamp(tx, 0, 21);
      sun.position.set(over - 11, 28, -5);
      sun.target.position.set(over, 0, 0);
      for (const act of acts) act(t, clock);
      renderer.render(scene, eye);
    },
  };
}
/** When, where the eye is, and what it looks at. The words stand in the top left corner, or in the middle of the left side at both ends of the film. */
const EYE = [
  [0, 17.5, 9.5, 19, 16.6, 0.9, 0], [4.6, 16.8, 10.5, 20, 16, 0.8, 0], [T.scatter + 1.6, 15, 22, 20, 15, 0, -3.4], [T.guess, 15, 22.5, 20, 15, 0, -3.4], [T.snap, 15.4, 21, 19, 15.4, 0, -3],
  [T.walk, 0, 16.5, 15.5, 0, 0, -1.9], [T.walk + 1.2, 1, 16.5, 15.5, 1, 0, -1.9], [T.stood, 18, 17.5, 16.5, 18, 0, -1.8], [T.back + 0.4, 18, 17.5, 16.5, 18, 0, -1.8], [T.found, -1.6, 16.5, 15.5, -1.6, 0, -1.9], [T.found + 1.4, -1.6, 16.5, 15.5, -1.6, 0, -1.9],
  [T.rise + 1.2, 6, 11, 34, 5, 10, -20], [T.stars, 8, 9, 38, 3, 47, -62], [T.end, 8, 10, 40, 2, 49, -62],
];
const PHONE = [
  [0, 21, 15, 22, 21, 4.4, 0], [4.6, 21, 15.5, 23, 21, 4.4, 0], [T.scatter + 1.6, 16.8, 34, 29, 16.8, 0, -5], [T.guess, 16.8, 34.5, 29, 16.8, 0, -5], [T.snap, 16.8, 33, 28, 16.8, 0, -5],
  [T.walk, -1, 17.5, 15, -1, 0, -3.4], [T.walk + 1.2, 0, 17.5, 15, 0, 0, -3.4], [T.stood, 20.4, 18, 15.5, 20.4, 0, -3.4], [T.back + 0.4, 20.4, 18, 15.5, 20.4, 0, -3.4], [T.found, 0.6, 17.5, 15, 0.6, 0, -3.4], [T.found + 1.4, 0.6, 17.5, 15, 0.6, 0, -3.4],
  [T.rise + 1.2, 8, 12, 40, 9, 14, -20], [T.stars, 12.5, 9, 48, 14, 58, -62], [T.end, 12.5, 10, 50, 14, 59, -62],
];

/** Where each scrap ends up lying. */
const LIE = (() => {
  const random = rng(11);
  return SCRAPS.map((_, i) => {
    const [column, row] = [i % 6, Math.floor(i / 6)];
    return { x: 6.6 + column * 3.5 + (random() - 0.5) * 1.5 + row * 0.7, z: -5.2 + row * 4.1 + (random() - 0.5) * 1.7, turn: (random() - 0.5) * 0.85, late: random() * 1.9, side: random() < 0.5 ? -1 : 1 };
  });
})();

/** They fall, lie about, and are blown away. */
function scraps(to: Group): Act {
  const all = SCRAPS.map(([text, kind], i) => {
    const one = put(to, new Group());
    const sheet = put(one, new Group());
    sheet.rotation.x = -Math.PI / 2;
    const print = words(sheet, text, 0.38, [0, 0.1, 0.012], { role: ({ code: 'read', log: 'soft', state: 'wrote' } as const)[kind], mono: true, weight: 650, from: 'middle' });
    words(sheet, kind, 0.22, [-(print.wide / 2), -0.42, 0.012], { role: 'soft', weight: 500 });
    solid(sheet, slab(print.wide + 0.6, 1.35, 0.05, { round: 0.06 }), matter('paper', { roughness: 0.8, metalness: 0 }));
    return { one, ...LIE[i]! };
  });
  return (t) => {
    all.forEach(({ one, x, z, turn, late, side }, i) => {
      const from = T.scatter - 0.2 + late;
      const down = win(from, from + 0.9, t);
      const gone = win(T.wind + i * 0.025, T.wind + 1.1 + i * 0.025, t);
      one.visible = down > 0 && gone < 1;
      const fall = 1 - ease.out(down);
      const blown = gone * gone;
      one.position.set(x + Math.sin(fall * 7) * fall * 1.6 + blown * 34, 0.05 + i * 0.012 + fall * 13 + Math.sin(gone * Math.PI) * 3 + blown * 5, z + blown * side * 6);
      one.rotation.set(fall * side * 1.4 + blown * 3, turn + fall * 2.2 + blown * 4, blown * side * 2.5);
    });
  };
}

/** Somebody tries to join them, and it does not hold. */
function guesses(to: Group): Act {
  const PAIRS = [[2, 0], [10, 7], [4, 13], [8, 2], [17, 11], [5, 10], [15, 6]] as const;
  const all = PAIRS.map(([a, b], i) => {
    const [from, on] = [LIE[a]!, LIE[b]!];
    const high = 1.5 + Math.hypot(from.x - on.x, from.z - on.z) * 0.22;
    const material = glow('warn', 0.8);
    const line = solid(to, tube([[from.x, 0.2, from.z], [lerp(from.x, on.x, 0.25), high, lerp(from.z, on.z, 0.25)], [lerp(from.x, on.x, 0.75), high, lerp(from.z, on.z, 0.75)], [on.x, 0.2, on.z]], 0.06, 40), material, [0, 0, 0], false) as Mesh<TubeGeometry>;
    const mark = put(to, new Group(), [(from.x + on.x) / 2, high + 0.55, (from.z + on.z) / 2]);
    mark.rotation.x = FACING;
    words(mark, '?', 0.8, [0, 0, 0.03], { role: 'onGold', weight: 800, from: 'middle' });
    solid(mark, slab(0.95, 1.05, 0.14, { round: 0.3 }), glow('warn', 0.35));
    return { line, material, mark, from: T.guess + 0.2 + i * 0.52 };
  });
  return (t, clock) => {
    all.forEach(({ line, material, mark, from }, i) => {
      const drawn = ease.inOut(win(from, from + 0.5, t));
      const lost = win(from + 1.25, from + 1.7, t);
      line.visible = drawn > 0.01 && lost < 0.99;
      line.geometry.setDrawRange(Math.floor(40 * lost) * 48, Math.floor(40 * (drawn - lost)) * 48);
      material.opacity = 1 - lost * 0.5;
      const much = ease.back(win(from + 0.4, from + 0.65, t)) * (1 - win(T.snap + 0.4 + i * 0.04, T.snap + 0.8 + i * 0.04, t));
      mark.visible = much > 0.01;
      mark.scale.setScalar(Math.max(0.001, much));
      mark.rotation.z = Math.sin(clock * 3 + i) * 0.09;
    });
  };
}

/** The boxes come up under the feet, and each keeps a card of what it did. */
function chart(to: Group, run: Run): Act {
  const onWay = new Set(run.why.flatMap(({ from, to: cause }) => [from, cause]));
  const all = run.steps.map((step, i) => {
    const x = boxAt(i);
    const fork = step.id === run.fork.id;
    const one = put(to, new Group(), [x, 0, 0]);
    const face = put(one, new Group(), [0, 0.45, 0]);
    face.rotation.x = -Math.PI / 2;
    const paint = matter('tile', { transparent: true });
    solid(face, slab(fork ? 3.7 : 3.05, 2.05, 0.39, { fork }), paint);
    const rim = glow('gold', 0.6);
    solid(face, slab(fork ? 3.84 : 3.19, 2.19, 0.09, { fork, round: 0.28 }), rim, [0, 0, -0.34], false);
    const name = words(face, step.name, 0.36, [0, 0.42, 0.012], { from: 'middle' });

    const card = put(to, new Group(), [x, 0.8, 3.5]);
    card.rotation.x = FACING;
    const sheet = matter('paper', { transparent: true, roughness: 0.75, metalness: 0 });
    solid(card, slab(3.7, 1.75, 0.1, { round: 0.16 }), sheet);
    const edge = glow('green', 0.6);
    solid(card, slab(3.88, 1.93, 0.06, { round: 0.22 }), edge, [0, 0, -0.05], false);
    const rows = [
      ...step.reads.map(([key]) => [`read ${key}`, 'read'] as const),
      ...step.writes.map(([key, value]) => [`${key} = ${value}`, 'ink'] as const),
      ...(fork ? [[`no rule matched`, 'wrote'] as const] : []),
    ];
    const prints = [words(card, step.id, 0.28, [-1.65, 0.52, 0.02], { role: 'wrote', mono: true, weight: 700 }), ...rows.map(([text, role], r) => words(card, text, 0.36, [-1.65, 0.02 - r * 0.5, 0.02], { role, weight: 700 }))];
    return { one, x, paint, rim, name, card, sheet, edge, prints, way: onWay.has(step.id), on: reaches(i) };
  });
  return (t) => {
    const leaves = win(T.rise + 0.5, T.rise + 1.8, t);
    for (const { one, x, paint, rim, name, card, sheet, edge, prints, way, on } of all) {
      const up = win(on - 1.15, on - 0.55, t);
      one.visible = up > 0.01 && leaves < 0.99;
      one.scale.setScalar(Math.max(0.001, ease.back(up)));
      one.position.y = -leaves * 5;
      const green = way ? win(backAt(x) - 0.08, backAt(x) + 0.12, t) : 0;
      const quiet = way ? 0 : win(T.back + 0.6, T.back + 1.2, t) * 0.65;
      const stood = win(on - 0.1, on + 0.1, t);
      rim.color.copy(colour.line).lerp(colour.gold, stood).lerp(colour.green, green);
      rim.emissive = rim.color;
      rim.opacity = 1 - quiet;
      paint.opacity = 1 - quiet;
      fade(name, 1 - quiet);
      const kept = ease.back(win(on + 0.15, on + 0.45, t)) * (1 - leaves);
      card.visible = kept > 0.01;
      card.scale.setScalar(Math.max(0.001, kept));
      card.position.z = lerp(1, 3.5, clamp(kept));
      sheet.opacity = 1 - quiet;
      for (const print of prints) fade(print, 1 - quiet);
      edge.visible = green > 0.01;
      edge.opacity = green;
    }
  };
}

/** The feet, the prints they leave, and the way of each print to its place in the sky. */
function walker(to: Scene, dot: CanvasTexture): Act {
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
  const prints = Array.from({ length: STEPS }, (_, n) => ({ ...make(n, 0.78, 0.35), from: lie(n), star: light(dot, 'gold'), end: ends[n], late: rng(n + 3)() }));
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

    prints.forEach(({ mesh, material, from, star, end, late }, n) => {
      const came = clamp((q - n) * 4 + 1) * win(T.walk, T.walk + 0.1, t);
      const back = win(backAt(from.x) - 0.06, backAt(from.x) + 0.1, t) * (from.x > -0.8 ? 1 : 0);
      const fly = win(T.rise + late * 0.7, T.rise + 2.5 + late * 0.8, t);
      const much = came * (1 - win(0, 0.25, fly));
      mesh.visible = much > 0.01;
      mesh.position.copy(from);
      mesh.position.y += fly * 6;
      material.opacity = much;
      material.color.lerpColors(colour.gold, colour.green, back);
      material.emissive = material.color;
      material.emissiveIntensity = 0.35 + back * 0.4 + fly * 2;
      // from here it is a light. Those that find no place in the foot go out on the way
      const lit = win(0.02, 0.2, fly) * (end ? 1 : 1 - win(0.5, 0.9, fly));
      star.visible = lit > 0.01;
      if (!star.visible) return;
      const v = ease.inOut(fly);
      star.position.lerpVectors(from, end ?? STAR, v);
      star.position.y += Math.sin(Math.PI * v) * (6 + late * 9);
      const toe = n >= SOLE.length;
      star.scale.setScalar(lerp(1.6, toe ? 7.6 : 4.4, v) * (1 + Math.sin(clock * 2.1 + late * 20) * 0.1));
      star.material.color.copy(colour.green).lerp(colour.gold, toe ? v : 0.12);
      star.material.opacity = lit;
    });
  };
}

/** The result, and the question about it. Both stay until the walk back has found the cause. */
function question(to: Group, run: Run): Act {
  const [key, value] = run.steps.at(-1)!.writes[0]!;
  const [x, total] = [LAST_X, run.steps[0]!.writes[0]!];
  const make = (text: string, role: 'gold' | 'green' | 'blue', at: V, high: number) => {
    const one = put(to, new Group(), at);
    one.rotation.x = FACING;
    const print = words(one, text, high, [0, 0, 0.02], { role: 'onGold', weight: 750, from: 'middle' });
    solid(one, slab(print.wide + high * 1.5, high * 2.1, 0.18, { round: high * 0.55 }), glow(role, 0.3));
    return one;
  };
  const answer = make(`${key} ${value}`, 'gold', [x, 1.4, -0.9], 0.62);
  const why = make('why?', 'blue', [x + 2.3, 2.9, -1.1], 0.5);
  const cause = make(`because ${total[0]} = ${total[1]}`, 'green', [0, 2.6, -0.9], 0.54);
  return (t, clock) => {
    const down = win(0.1, 0.8, t);
    const leaves = win(T.rise, T.rise + 0.6, t);
    // while the pieces lie about, the answer lies among them; when the chart is there it stands over the last box
    const lifted = ease.inOut(win(T.stood - 0.8, T.stood, t));
    const away = win(T.wind + 0.4, T.wind + 1, t) * (1 - win(T.stood - 0.9, T.stood - 0.6, t));
    const show = (one: Group, much: number, y: number) => {
      one.visible = much > 0.01;
      one.scale.setScalar(Math.max(0.001, much));
      one.position.y = y + Math.sin(clock * 1.7 + one.position.x) * 0.06;
    };
    show(answer, clamp(down * 3) * (1 - leaves) * (1 - away), lerp(1.4, 2.5, lifted) + (1 - ease.out(down)) * 9);
    const asked = Math.max(win(T.ask, T.ask + 0.3, t) * (1 - win(T.wind + 0.3, T.wind + 0.7, t)), win(T.back - 0.3, T.back, t));
    show(why, ease.back(asked) * (1 - leaves), lerp(2.9, 4, lifted));
    show(cause, ease.back(win(T.found, T.found + 0.3, t)) * (1 - leaves), 2.6);
  };
}

/** The night sky, the lines of the foot, and the star above it. */
function heaven(to: Scene, dot: CanvasTexture, cross: CanvasTexture): Act {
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
