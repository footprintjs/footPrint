/** The old way: sheets of code in many files, the lines a run of them prints, and the joins somebody tries between them. */
import { Group, Mesh, MeshBasicMaterial, PlaneGeometry, type Object3D, type TubeGeometry } from 'three';
import { colour, fade, glow, matter, printed, put, slab, solid, tube, words } from '../../film/look.ts';
import { ease, lerp, win } from '../../film/math.ts';
import { DRAWN, FILES, FLIES, GUESSES, LOGS, OLD, SHEETS, STRIPS, TIDIES, boxOf, floats, placeOf, reading, risesAt, tidyAt, writtenAt } from '../plan.ts';
import { T } from '../script.ts';
import { FACING, type Act } from './stage.ts';

const [WIDE, HIGH] = [3.35, 2.15];
const WORD = /('[^']*'?)|\b(const|let|for|of|if|return|export|await|async|switch|case)\b|([^'\w]+|\w+)/g;
/** One sheet: the name of its file, and a few lines, in ink of three colours. */
function print(to: Object3D, file: string, lines: readonly string[]) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [670, 430];
  const pen = canvas.getContext('2d')!;
  const font = (px: number) => `600 ${px}px 'JetBrains Mono', ui-monospace, Menlo, monospace`;
  const map = printed(canvas, font(38), () => {
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.textBaseline = 'middle';
    pen.font = font(34);
    pen.fillStyle = `#${colour.soft.getHexString()}`;
    pen.globalAlpha = 1;
    pen.fillText(file, 40, 56);
    pen.globalAlpha = 0.3;
    pen.fillRect(40, 88, 590, 2);
    pen.globalAlpha = 1;
    pen.font = font(38);
    lines.forEach((line, i) => {
      let x = 40;
      for (const [bit, text, key] of line.matchAll(WORD)) {
        pen.fillStyle = `#${colour[text ? 'wrote' : key ? 'read' : 'ink'].getHexString()}`;
        pen.fillText(bit, x, 142 + i * 62);
        x += pen.measureText(bit).width;
      }
    });
    // what comes after the lines one can read
    pen.fillStyle = `#${colour.soft.getHexString()}`;
    pen.globalAlpha = 0.22;
    for (let i = lines.length; i < 5; i++) pen.fillRect(40 + (i % 2) * 40, 134 + i * 62, 300 - i * 34 + (file.length * 23) % 190, 15);
  });
  const face = put(to, new Mesh(new PlaneGeometry(WIDE, HIGH), new MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false })), [0, 0, 0.012]);
  face.renderOrder = 2;
}

/** The helper throws them on the table as it writes. At the turn they line up, and each becomes a box of the flow. */
export function sheets(to: Group): Act {
  const shape = slab(WIDE, HIGH, 0.06, { round: 0.07 });
  const all = FILES.map(([, file, ...lines]) => {
    const one = put(to, new Group());
    const flat = put(one, new Group());
    print(flat, file, lines);
    const sheet = matter('paper', { roughness: 0.8, metalness: 0 });
    sheet.emissive = colour.blue;
    solid(flat, shape, sheet);
    return { one, flat, sheet };
  });
  const label = words(put(to, new Group(), [15.4, 0.12, 3.5]), 'example code', 0.42, [0, 0, 0], { role: 'dim', weight: 600, from: 'middle' });
  label.rotation.x = -Math.PI / 2;
  return (t) => {
    const now = reading(t);
    all.forEach(({ one, flat, sheet }, i) => {
      const flown = win(writtenAt(i), writtenAt(i) + FLIES, t);
      const box = boxOf(i);
      const gone = win(risesAt(box) + 0.12, risesAt(box) + 0.4, t);
      one.visible = flown > 0 && gone < 1;
      if (!one.visible) return;
      sheet.emissiveIntensity = now?.kind === 'file' && i === now.n ? now.lit * 0.42 : 0;
      const [{ x, z, turn }, on, from] = [SHEETS[i]!, placeOf(box), floats(writtenAt(i))];
      const [far, tidy] = [ease.out(flown), ease.inOut(win(tidyAt(i), tidyAt(i) + TIDIES, t))];
      one.position.set(lerp(lerp(from.x - OLD, x, far), on.x - OLD, tidy), lerp(from.y - 0.5, 0.06 + i * 0.014, far) + Math.sin(Math.PI * flown) * 1.6 + Math.sin(Math.PI * tidy) * 0.9 + tidy * 0.2, lerp(lerp(from.z + 0.8, z, far), on.z, tidy));
      one.rotation.y = lerp(turn + (1 - far) * (i % 2 ? 3 : -3), 0, tidy);
      one.scale.setScalar(Math.max(0.001, lerp(0.12, 1, far) * (1 - gone * 0.4)));
      flat.rotation.x = lerp(FACING, -Math.PI / 2, far);
    });
    fade(label, win(T.done - 0.6, T.done, t) * (1 - win(T.turn, T.turn + 0.4, t)));
  };
}

/** What the run prints: a few lines, wherever they happen to fall. */
export function strips(to: Group): Act {
  const all = LOGS.map((text, i) => {
    const one = put(to, new Group());
    const flat = put(one, new Group());
    flat.rotation.x = -Math.PI / 2;
    const line = words(flat, text, 0.36, [0, 0, 0.012], { role: /^\w+:/.test(text) ? 'gold' : 'dim', mono: true, weight: 650, from: 'middle' });
    solid(flat, slab(line.wide + 0.55, 0.82, 0.08, { round: 0.14 }), matter('slot', { roughness: 0.6 }));
    return { one, ...STRIPS[i]! };
  });
  return (t) => {
    all.forEach(({ one, at, x, z, turn, side }, i) => {
      const down = win(at, at + 0.7, t);
      const fall = 1 - ease.out(down);
      const cleared = win(T.turn + 0.2 + i * 0.04, T.turn + 1.1 + i * 0.04, t);
      one.visible = down > 0 && cleared < 1;
      one.position.set(x, 0.36 + i * 0.012 + fall * 12 + cleared ** 2 * 18, z);
      one.rotation.set(0, turn + fall * side * 1.6, fall * 0.5);
    });
  };
}

/** It tries to join them, and it does not hold. */
export function guesses(to: Group): Act {
  const all = GUESSES.map(({ from, to: on, at }) => {
    const high = 1.7 + Math.hypot(from.x - on.x, from.z - on.z) * 0.12;
    const material = glow('warn', 0.8);
    const line = solid(to, tube([[from.x, 0.45, from.z], [lerp(from.x, on.x, 0.25), high, lerp(from.z, on.z, 0.25)], [lerp(from.x, on.x, 0.75), high, lerp(from.z, on.z, 0.75)], [on.x, 0.3, on.z]], 0.065, 40), material, [0, 0, 0], false) as Mesh<TubeGeometry>;
    const mark = put(to, new Group(), [(from.x + on.x) / 2, high + 0.55, (from.z + on.z) / 2]);
    mark.rotation.x = FACING;
    words(mark, '?', 0.8, [0, 0, 0.03], { role: 'onGold', weight: 800, from: 'middle' });
    solid(mark, slab(0.95, 1.05, 0.14, { round: 0.3 }), glow('warn', 0.35));
    return { line, material, mark, at };
  });
  return (t, clock) => {
    all.forEach(({ line, material, mark, at }, i) => {
      const drawn = ease.inOut(win(at, at + DRAWN, t));
      const lost = win(at + 1.3, at + 1.75, t);
      line.visible = drawn > 0.01 && lost < 0.99;
      line.geometry.setDrawRange(Math.floor(40 * lost) * 48, Math.floor(40 * (drawn - lost)) * 48);
      material.opacity = 1 - lost * 0.5;
      const much = ease.back(win(at + DRAWN - 0.1, at + DRAWN + 0.15, t)) * (1 - win(T.snap + 0.3, T.snap + 0.6, t));
      mark.visible = much > 0.01;
      mark.scale.setScalar(Math.max(0.001, much));
      mark.rotation.z = Math.sin(clock * 3 + i) * 0.09;
    });
  };
}
