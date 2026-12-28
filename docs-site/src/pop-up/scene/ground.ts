/** The sheet with the drawing on it, and what becomes of it when the drawing is turned into code: scraps, with lines of code on their backs. */
import { BufferAttribute, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshLambertMaterial, Mesh, PlaneGeometry, Quaternion, ShadowMaterial, Vector3, BoxGeometry, Euler, type Object3D } from 'three';
import { ease, lerp, rng, win } from '../../film/math.ts';
import { printed, put, solid } from '../../film/things.ts';
import { HOUSES, SHEET, WAYS, torn } from '../plan.ts';
import { T } from '../script.ts';
import { INK, fontOf, paint, type Act } from './cut.ts';

const PX = 24; // for one unit of the sheet
const { wide: W, long: L, z: MID } = SHEET;
const YELLOW = '#fde9a4';

/** Draws the chart by hand: its boxes, its arrows and its names. */
function drawing() {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [W * PX, L * PX];
  const pen = canvas.getContext('2d')!;
  const write = () => {
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.fillStyle = YELLOW;
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.fillStyle = 'rgb(176 120 30 / 0.2)';
    for (let i = 1; i < W; i++) if (i % 2 === 0) pen.fillRect(i * PX, 0, i % 10 ? 1 : 2.4, canvas.height);
    for (let i = 1; i < L; i++) if (i % 2 === 0) pen.fillRect(0, i * PX, canvas.width, i % 10 ? 1 : 2.4);
    pen.setTransform(PX, 0, 0, PX, (W / 2) * PX, (L / 2 - MID) * PX);
    [pen.strokeStyle, pen.lineWidth, pen.lineCap, pen.lineJoin] = [INK, 0.3, 'round', 'round'];
    for (const way of Object.values(WAYS)) {
      pen.beginPath();
      way.getSpacedPoints(160).slice(8, -10).forEach(({ x, z }, i) => (i ? pen.lineTo(x, z) : pen.moveTo(x, z)));
      pen.stroke();
    }
    for (const { name, kind, x, z, wide, deep } of HOUSES) {
      const [a, b] = [wide / 2, deep / 2];
      pen.beginPath();
      if (kind === 'rule') for (const [p, q] of [[-a + 2, -b], [a - 2, -b], [a, 0], [a - 2, b], [-a + 2, b], [-a, 0]] as const) pen.lineTo(x + p, z + q);
      else pen.roundRect(x - a, z - b, wide, deep, kind === 'end' ? b : 0.4);
      pen.closePath();
      pen.fillStyle = '#fff6d6';
      pen.fill();
      pen.stroke();
      pen.save();
      pen.translate(x, z + 0.08);
      pen.scale(1 / 40, 1 / 40);
      [pen.fillStyle, pen.textAlign, pen.textBaseline, pen.font] = [INK, 'center', 'middle', fontOf(54)];
      pen.fillText(name, 0, 0, (wide - (kind === 'step' ? 0.8 : 2)) * 40);
      pen.restore();
      // the arrow that comes in
      pen.beginPath();
      pen.moveTo(x - 0.75, z + b + 1.15);
      pen.lineTo(x, z + b + 0.2);
      pen.lineTo(x + 0.75, z + b + 1.15);
      pen.stroke();
    }
  };
  return printed(canvas, [fontOf(54)], write);
}
const LINES = ["import { db } from './db';", 'if (total > 100) {', "  tier = 'premium';", '} else {', 'await ship(order);', 'const day = plan(o);', 'export async function', 'return next(order);', '// TODO: why?', 'try { await send(o)', '} catch (error) {', 'for (const p of prices)', "  ship = 'standard';", 'switch (order.type) {', 'notify(user, day);', 'log.info(order.id);'];
/** Lines of code, for the backs of the scraps. */
function code() {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1024, 1024];
  const pen = canvas.getContext('2d')!;
  return printed(canvas, [fontOf(20, true)], () => {
    pen.fillStyle = '#f4f5f7';
    pen.fillRect(0, 0, 1024, 1024);
    pen.font = fontOf(23, true);
    const random = rng(5);
    for (let col = 0; col < 4; col++) for (let row = 0; row < 34; row++) {
      pen.fillStyle = ['#1f4f96', '#a2431c', '#2a1d10', '#17683a'][Math.floor(random() * 4)]!;
      pen.fillText(LINES[Math.floor(random() * LINES.length)]!, col * 256 + 8, row * 30 + 24, 244);
    }
  });
}

const [COLS, ROWS] = [9, 16];
/** All the scraps in one drawing: where each one lies on the sheet, and where it falls to. */
function scraps(to: Object3D, face: MeshLambertMaterial) {
  const [w, l] = [W / COLS, L / ROWS];
  const count = COLS * ROWS;
  const make = (material: MeshLambertMaterial, under: boolean) => {
    const plane = new PlaneGeometry(w, l, 1, 1).rotateX(under ? Math.PI / 2 : -Math.PI / 2);
    const from = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const [col, row] = [i % COLS, Math.floor(i / COLS)];
      from.set(under ? [((i * 7) % 4) / 4, ((i * 5) % 8) / 8] : [col / COLS, 1 - (row + 1) / ROWS], i * 2);
    }
    plane.setAttribute('from', new InstancedBufferAttribute(from, 2));
    const [du, dv] = under ? [0.25, 0.125] : [1 / COLS, 1 / ROWS];
    const uv = plane.getAttribute('uv') as BufferAttribute;
    for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) * du, uv.getY(i) * dv);
    const mine = material.clone();
    mine.onBeforeCompile = (shader) => {
      shader.uniforms['uGrey'] = GREY;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 from;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = uv + from;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uGrey;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15))) * vec3(0.86, 0.9, 0.98), uGrey);');
    };
    const mesh = new InstancedMesh(plane, mine, count);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    to.add(mesh);
    return mesh;
  };
  const meshes = [make(face, false), make(new MeshLambertMaterial({ map: code() }), true)];
  const random = rng(11);
  const pieces = Array.from({ length: count }, (_, i) => {
    const [col, row] = [i % COLS, Math.floor(i / COLS)];
    const [turn, far] = [random() * Math.PI * 2, Math.sqrt(random())];
    const over = random() < 0.72; // most of them lie with the code up
    return {
      home: new Vector3((col + 0.5) * w - W / 2, 0, (row + 0.5) * l - L / 2 + MID), late: (row / ROWS) * 0.7 + random() * 0.3,
      heap: new Vector3(Math.cos(turn) * far * 19, 0.12 + (1 - far) * random() * 7.5, Math.sin(turn) * far * 17 + 4),
      turned: new Quaternion().setFromEuler(new Euler((over ? Math.PI : 0) + (random() - 0.5) * 0.75, random() * Math.PI * 2, (random() - 0.5) * 0.75)),
      up: 9 + random() * 15, spin: random() * 6,
    };
  });
  const [at, how, flat, one, matrix, wobble] = [new Vector3(), new Quaternion(), new Quaternion(), new Vector3(1, 1, 1), new Matrix4(), new Quaternion()];
  const axis = new Vector3(0.6, 0.2, 0.75).normalize();
  return (t: number, clock: number) => {
    const digs = win(T.digs, T.digs + 0.15, t) * (1 - win(T.back - 0.1, T.back, t));
    pieces.forEach(({ home, late, heap, turned, up, spin }, i) => {
      const much = torn(t, late);
      const goes = ease.inOut(much);
      at.lerpVectors(home, heap, goes);
      at.y += Math.sin(Math.PI * goes) * up;
      how.slerpQuaternions(flat, turned, goes).multiply(wobble.setFromAxisAngle(axis, Math.sin(Math.PI * much) * spin));
      // somebody digs in the heap: some of them fly up again
      if (digs && i % 9 === 0) { const jump = Math.max(0, Math.sin(clock * 1.7 + i)); at.y += jump * 5 * digs; how.multiply(wobble.setFromAxisAngle(axis, jump * 2 * digs)); }
      matrix.compose(at, how, one);
      for (const mesh of meshes) mesh.setMatrixAt(i, matrix);
    });
    for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
  };
}
const GREY = { value: 0 };

export function ground(to: Object3D): (t: number, clock: number, grey: number) => void {
  const face = new MeshLambertMaterial({ map: drawing() });
  const whole = put(to, new Group());
  solid(whole, new BoxGeometry(W, 0.4, L), paint('#f7d983'), [0, -0.21, MID]);
  const plane = put(whole, new Mesh(new PlaneGeometry(W, L).rotateX(-Math.PI / 2), face), [0, 0, MID]);
  plane.receiveShadow = true;
  const shade = new ShadowMaterial({ opacity: 0.26, color: '#2a0d00' });
  const desk = put(to, new Mesh(new PlaneGeometry(400, 400).rotateX(-Math.PI / 2), shade), [0, -0.42, 0]);
  desk.receiveShadow = true;
  const loose = put(to, new Group());
  const fly = scraps(loose, face);
  return (t, clock, grey) => {
    GREY.value = grey;
    loose.visible = t > T.tears && t < T.whole;
    whole.visible = !loose.visible;
    if (loose.visible) fly(t, clock);
    shade.opacity = lerp(0.26, 0.34, grey);
  };
}
