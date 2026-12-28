/**
 * Makes the pictures of the real world again. Nothing in them is downloaded: the clouds are numbers (air.py), and the
 * things are built from a few boxes and rods (studio.py). Blender draws them one after the other in the light of one
 * sun, and it is stopped when it takes too much memory. Then each picture is kept small enough for a phone.
 *
 *   node src/real/bake/bake.mjs <folder for the large files> [name ...] [--quick]     (--quick: small, only for a look)
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { field } from './field.mjs';
import { plane } from './plane.mjs';

const BLENDER = process.env.BLENDER ?? '/opt/homebrew/bin/blender';
const MOST = 18e9; // bytes
const CLOUDS = {
  near: { seed: 4, voxel: 0.36, towers: [[70, 150, 52, 20], [125, 200, 60, 30], [-120, 216, 60, 14]], wisps: 0.5 },
  puff: { by: 'puff', seed: 3 },
  far: { seed: 8, x: [-1500, 1500], y: [236, 2600], z: [-16, 30], voxel: 4, tall: 12, heads: 9, small: 5, head: 40, fine: 3, edge: 5 },
};
/** The light above the clouds: high up, where the sky is of a deep blue. */
const HIGH = { exposure: 0.62, look: 'AgX - High Contrast', alt: 9500, ozone: 2.2, el: 14, aer: 0.4 };
/** Who draws it and how, then how wide it is kept and how exactly. */
const PICTURES = {
  'sky-wide': ['above', { ...HIGH, wide: 1800, high: 1125, samples: 40, pitch: 97, volumes: ['near', 'far'] }, 1800, 62],
  'sky-tall': ['above', { ...HIGH, wide: 900, high: 1620, samples: 40, lens: 30, pitch: 104, cam: [34, -60, 9], yaw: -14, volumes: ['near', 'far'] }, 900, 62],
  through: ['above', { ...HIGH, exposure: 1.15, look: 'AgX - Base Contrast', wide: 800, high: 1100, samples: 32, lens: 30, pitch: 34, cam: [-20, 40, 46], volumes: ['near'] }, 700, 46],
  'ground-wide': ['ground', { wide: 1800, high: 1125, samples: 48, across: 96 }, 1800, 56],
  'ground-tall': ['ground', { wide: 900, high: 1620, samples: 48, across: 70 }, 900, 56],
  storm: ['above', { ...HIGH, exposure: 0.35, film: true, wide: 560, high: 280, samples: 48, lens: 50, pitch: 88, cam: [0, -132, 14], tint: [0.42, 0.47, 0.58], dens: 2.4, volumes: ['puff'] }, 560, 60],
  plane: ['plane', {}, 560, 84],
  watch: ['watch', {}, 360, 80],
  memory: ['memory', {}, 640, 80],
  recorder: ['recorder', {}, 760, 82],
  pencil: ['pencil', {}, 300, 86],
  'pencil-green': ['pencil', { colour: [0.02, 0.36, 0.15] }, 300, 86],
  tower: ['tower', {}, 200, 86],
  field: ['field', { what: 'field' }, 1320, 56],
  'field-plane': ['field', { what: 'plane' }, 396, 82],
  'field-plane-blue': ['field', { what: 'plane', paper: [0.42, 0.7, 0.98] }, 396, 82],
  'field-shade': ['field', { what: 'shade' }, 300, 60],
  'field-cart': ['field', { what: 'cart' }, 420, 82],
  'field-clock': ['field', { what: 'clock' }, 252, 84],
  'lamp-off': ['lamp', {}, 96, 86],
  'lamp-green': ['lamp', { colour: [0.02, 0.3, 0.1], glow: [0.05, 1, 0.22], strong: 0.8 }, 96, 86],
  'lamp-amber': ['lamp', { colour: [0.5, 0.16, 0.0], glow: [1, 0.3, 0.0], strong: 0.8 }, 96, 86],
  'lamp-red': ['lamp', { colour: [0.4, 0.02, 0.01], glow: [1, 0.05, 0.02], strong: 1.1 }, 96, 86],
};

/** What a picture needs from the page before Blender can draw it. */
const ASKS = { field, plane };

const [folder, ...rest] = process.argv.slice(2);
if (!folder) throw new Error('Say a folder for the large files.');
mkdirSync(folder, { recursive: true });
const [quick, names] = [rest.includes('--quick'), rest.filter((one) => !one.startsWith('--'))];
const more = JSON.parse(process.env.WITH ?? '{}'); // other settings for one try

/** One program in Blender, with an eye on its memory. */
async function blender(script, out, settings) {
  const child = spawn(BLENDER, ['-b', '--factory-startup', '-P', fileURLToPath(new URL(`./${script}.py`, import.meta.url)), '--', out, JSON.stringify(settings)]);
  let said = '';
  for (const each of [child.stdout, child.stderr]) each.on('data', (data) => { said += data; });
  const watch = setInterval(() => {
    const { stdout } = spawnSync('footprint', ['-p', String(child.pid)], { encoding: 'utf8' }); // empty when it has just ended
    const [, much, unit] = /phys_footprint: ([\d.]+) ([KMG])B/.exec(stdout) ?? [];
    if (much * { K: 1e3, M: 1e6, G: 1e9 }[unit] > MOST) { said += '\nError: too much memory'; child.kill('SIGKILL'); }
  }, 2500);
  watch.unref();
  await new Promise((done) => { child.on('close', done); });
  clearInterval(watch);
  const wrong = said.match(/^.*Error.*$/gm);
  if (wrong || !existsSync(out)) throw new Error(`${script}: ${wrong?.join('\n') ?? said.slice(-600)}`);
  console.log(script, said.match(/took ([\d.]+)/g)?.at(-1), out);
}

for (const [name, [script, settings, width, quality]] of Object.entries(PICTURES)) {
  if (names.length && !names.includes(name)) continue;
  for (const cloud of settings.volumes ?? []) if (!existsSync(join(folder, `${cloud}.vdb`))) await blender(CLOUDS[cloud].by ?? 'sea', join(folder, `${cloud}.vdb`), CLOUDS[cloud]);
  const small = quick && settings.wide ? { wide: Math.round(settings.wide / 3), high: Math.round(settings.high / 3), samples: 16 } : {};
  const png = join(folder, `${name}${quick ? '-quick' : ''}.png`);
  await blender(script, png, { ...settings, ...(await ASKS[script]?.(folder)), ...small, ...more, ...(settings.volumes && { volumes: settings.volumes.map((cloud) => join(folder, `${cloud}.vdb`)) }) });
  if (quick) continue;
  const kept = fileURLToPath(new URL(`../pictures/${name}.webp`, import.meta.url));
  await sharp(png).resize({ width, withoutEnlargement: true }).webp({ quality, alphaQuality: 80, effort: 6, smartSubsample: true }).toFile(kept);
  console.log(name, Math.round(statSync(kept).size / 1024), 'KB');
}
