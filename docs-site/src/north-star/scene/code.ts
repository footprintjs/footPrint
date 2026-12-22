/** Sheets of code in many files, the lines a run of them prints, and the joins somebody guesses between them. */
import { CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, type Object3D, type TubeGeometry } from 'three';
import { colour, fade, glow, matter, put, slab, solid, tube, words } from '../../film/look.ts';
import { ease, lerp, win } from '../../film/math.ts';
import { DRAWN, FILES, GUESSES, LOGS, SHEETS, STRIPS, reading } from '../plan.ts';
import { T } from '../script.ts';
import { FACING, type Act } from './stage.ts';

const [WIDE, HIGH] = [3.35, 2.15];
const WORD = /('[^']*'?)|\b(const|let|for|of|if|return|export|await|async|switch|case)\b|([^'\w]+|\w+)/g;
/** One sheet: the name of its file, and a few lines, in ink of three colours. */
function print(to: Object3D, [file, ...lines]: readonly string[]) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [670, 430];
  const pen = canvas.getContext('2d')!;
  pen.textBaseline = 'middle';
  pen.font = "600 34px 'JetBrains Mono', ui-monospace, Menlo, monospace";
  pen.fillStyle = `#${colour.soft.getHexString()}`;
  pen.fillText(file!, 40, 56);
  pen.globalAlpha = 0.3;
  pen.fillRect(40, 88, 590, 2);
  pen.globalAlpha = 1;
  pen.font = "600 38px 'JetBrains Mono', ui-monospace, Menlo, monospace";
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
  for (let i = lines.length; i < 5; i++) pen.fillRect(40 + (i % 2) * 40, 134 + i * 62, 300 - i * 34 + (file!.length * 23) % 190, 15);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const face = put(to, new Mesh(new PlaneGeometry(WIDE, HIGH), new MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false })), [0, 0, 0.012]);
  face.renderOrder = 2;
}

/** How a wind takes a thing that lies on the table. */
const blown = (t: number, i: number) => win(T.wind + i * 0.022, T.wind + 1.1 + i * 0.022, t);
function lay(one: Group, { x, z, turn, side }: { readonly x: number; readonly z: number; readonly turn: number; readonly side: number }, y: number, gone: number) {
  const off = gone * gone;
  one.position.set(x + off * 34, y + Math.sin(gone * Math.PI) * 3 + off * 5, z + off * side * 6);
  one.rotation.set(off * 3, turn + off * 4, off * side * 2.5);
}

export function sheets(to: Group): Act {
  const shape = slab(WIDE, HIGH, 0.06, { round: 0.07 });
  const all = FILES.map((file, i) => {
    const one = put(to, new Group());
    const flat = put(one, new Group());
    flat.rotation.x = -Math.PI / 2;
    print(flat, file);
    const sheet = matter('paper', { roughness: 0.8, metalness: 0 });
    sheet.emissive = colour.blue;
    solid(flat, shape, sheet);
    return { one, sheet, ...SHEETS[i]! };
  });
  const label = put(to, new Group(), [15.4, 0.03, 3.45]);
  label.rotation.x = -Math.PI / 2;
  const says = words(label, 'example code', 0.42, [0, 0, 0], { role: 'dim', weight: 600, from: 'middle' });
  return (t) => {
    const now = reading(t);
    fade(says, win(T.read, T.read + 0.6, t) * (1 - win(T.wind, T.wind + 0.4, t)));
    all.forEach(({ one, sheet, at, ...lie }, i) => {
      const out = win(at, at + 0.95, t);
      const gone = blown(t, i);
      one.visible = out > 0 && gone < 1;
      if (!one.visible) return;
      lay(one, lie, 0.06 + i * 0.014, gone);
      const [flown, high] = [ease.out(out), Math.sin(Math.PI * out)];
      if (out < 1) {
        // out of the hand, up, and down on the table
        one.position.set(lerp(19, lie.x, flown), lerp(2.6, one.position.y, flown) + high * 2.6, lerp(2, lie.z, flown));
        one.rotation.set((1 - flown) * 1.1 + high * lie.side * 0.5, lie.turn + (1 - flown) * lie.side * 2.4, high * lie.side * 0.4);
      }
      one.scale.setScalar(lerp(0.25, 1, ease.out(win(0, 0.5, out))));
      sheet.emissiveIntensity = i === now?.sheet ? now.lit * 0.42 : 0;
    });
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
    all.forEach(({ one, at, ...lie }, i) => {
      const down = win(at, at + 0.7, t);
      const gone = blown(t, i + 4);
      one.visible = down > 0 && gone < 1;
      if (!one.visible) return;
      lay(one, lie, 0.36 + i * 0.012, gone);
      const fall = 1 - ease.out(down);
      one.position.y += fall * 12;
      one.rotation.y += fall * lie.side * 1.6;
      one.rotation.z += fall * 0.5;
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
      const lost = win(at + 1.5, at + 1.95, t);
      line.visible = drawn > 0.01 && lost < 0.99;
      line.geometry.setDrawRange(Math.floor(40 * lost) * 48, Math.floor(40 * (drawn - lost)) * 48);
      material.opacity = 1 - lost * 0.5;
      const much = ease.back(win(at + DRAWN - 0.1, at + DRAWN + 0.15, t)) * (1 - win(T.snap + 0.3 + i * 0.05, T.snap + 0.7 + i * 0.05, t));
      mark.visible = much > 0.01;
      mark.scale.setScalar(Math.max(0.001, much));
      mark.rotation.z = Math.sin(clock * 3 + i) * 0.09;
    });
  };
}
