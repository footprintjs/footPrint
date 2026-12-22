// Makes the small files of the site from the large ones: node pictures/pack.mjs <folder that make.sh filled>
// Each picture becomes one AVIF and, for older browsers, one WebP. Where its frames are, and which prints they have, goes into spots.json.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import sharp from 'sharp';

const from = process.argv[2];
const to = new URL('../src/model/pictures/', import.meta.url).pathname;
await mkdir(to, { recursive: true });
const names = (await readdir(from)).filter((name) => name.endsWith('.png')).map((name) => name.slice(0, -4)).sort();
const spots = {};
for (const name of names) {
  const told = (await readFile(`${from}/${name}.log`, 'utf8')).match(/^SPOTS (.*)$/m);
  // by day and by night everything stands in the same places
  if (told && name.includes('-day')) spots[name.replace('-day', '')] = JSON.parse(told[1]);
}
await writeFile(new URL('../src/model/spots.json', import.meta.url), `${JSON.stringify(spots)}\n`);

const jobs = names.flatMap((name) => [[name, 'avif', { quality: 68, effort: 5 }], [name, 'webp', { quality: 86, effort: 5 }]]);
let bytes = 0;
await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const [name, kind, how] = job;
    const { size } = await sharp(`${from}/${name}.png`)[kind](how).toFile(`${to}${name}.${kind}`);
    bytes += size;
    console.log(`${name}.${kind} ${Math.round(size / 1024)} KB`);
  }
}));
console.log(`${names.length} pictures, ${Math.round(bytes / 1024)} KB in all`);
