/** What a feature page gives away: its film, its text for an AI, and the links to tell others. It needs api-docs.json: `npm run docs` in the root. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { register } from '../../node_modules/tsx/dist/esm/api/index.mjs';

register({ tsconfig: fileURLToPath(new URL('../tsconfig.pages.json', import.meta.url)) });
const from = (path) => import(new URL(`../src/by-feature/${path}`, import.meta.url).href);
const [{ FEATURES }, { cardOf }, { FILMS, fileOf }, { headOf, linksOf }, { textAt, textOf }] = await Promise.all(['list.ts', 'cards.ts', 'films.ts', 'share.ts', 'text.ts'].map(from));
const RAN = { code: 'const one = 1;', title: 'What the run wrote down', lines: ['Write one = 1'], told: true };
const PAGE = 'https://footprintjs.github.io/footPrint/features/';

test('each film belongs to a feature, begins with a question and is about a minute long', () => {
  const slugs = FEATURES.map(({ slug }) => slug);
  for (const [slug, { question, seconds, made, youtube }] of Object.entries(FILMS)) {
    assert.ok(slugs.includes(slug), `There is no feature “${slug}”.`);
    assert.match(question, /^[A-Z].*\?$/);
    assert.ok(seconds >= 30 && seconds <= 75, `${slug}: ${seconds} seconds`);
    assert.match(made, /^\d{4}-\d{2}-\d{2}$/);
    if (youtube) assert.match(youtube, /^[\w-]{11}$/, `${slug}: the address of a film has 11 letters`);
  }
  assert.equal(fileOf('fork', 'mp4'), 'https://footprintjs.github.io/films/fork.mp4');
});

test('a post on X has room for its words, and both links lead to the page', () => {
  for (const feature of FEATURES) {
    const [[, x], [, linkedin]] = linksOf(feature);
    const { searchParams } = new URL(x);
    // X counts every address as 23 letters, and there is a space before it
    assert.ok([...searchParams.get('text')].length + 24 <= 280, `${feature.slug}: ${searchParams.get('text')}`);
    assert.ok(searchParams.get('text').includes(feature.what));
    assert.equal(searchParams.get('url'), `${PAGE}${feature.slug}/`);
    assert.equal(linkedin, `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(`${PAGE}${feature.slug}/`)}`);
  }
});

test('beside a link stands the question and the picture of the film, or the first sentence and the picture of the site', () => {
  const metaOf = (slug) => Object.fromEntries(headOf(FEATURES.find((one) => one.slug === slug)).filter(({ tag }) => tag === 'meta').map(({ attrs }) => [attrs.property, attrs.content]));
  assert.equal(metaOf('fork')['og:title'], 'Fork: Why did my order go by road?');
  assert.equal(metaOf('fork')['og:image'], fileOf('fork', 'jpg'));
  const without = FEATURES.find(({ slug }) => !FILMS[slug]);
  if (without) assert.deepEqual(Object.keys(metaOf(without.slug)), ['og:title']);
  for (const feature of FEATURES) assert.ok(headOf(feature)[0].attrs.content.length <= 110, headOf(feature)[0].attrs.content);
  const video = JSON.parse(headOf(FEATURES.find(({ slug }) => slug === 'fork')).at(-1).content);
  assert.deepEqual([video['@type'], video.duration, video.contentUrl], ['VideoObject', 'PT48S', fileOf('fork', 'mp4')]);
});

test('the text for an AI has every card and every option of the page, and only whole addresses', () => {
  for (const feature of FEATURES) {
    const cards = feature.api.map(cardOf);
    const text = textOf(feature, RAN, cards, '1.2.3');
    assert.ok(text.startsWith(`# ${feature.name}: a feature of footprintjs 1.2.3\n\n${feature.what}\n`), text.slice(0, 200));
    for (const { name, line, first, more } of cards) {
      assert.ok(text.includes(`### ${name}\n\n${line}`), `${feature.slug}: ${name}`);
      for (const one of [...first, ...more]) assert.ok(text.includes(`- \`${one.name}\``) && text.includes(one.line), `${feature.slug}: ${name}, ${one.name}`);
    }
    for (const [, name] of feature.deeper.entries()) assert.ok(text.includes(`- ${name[0]}: https://`), `${feature.slug}: ${name[0]}`);
    assert.doesNotMatch(text, /(?:\]\(|: )\/footPrint|(?<!`)undefined|\[object/, feature.slug);
    // the plain text of a name has no places in it
    assert.doesNotMatch(text, /\.md#/, feature.slug);
    assert.equal(textAt(feature), `/footPrint/features/${feature.slug}.md`);
  }
});

test('the text has the code with what it imports, and an answer of a program as it stands', () => {
  const [feature] = FEATURES;
  const text = (more) => textOf(feature, { ...RAN, ...more }, [], '1.2.3');
  assert.ok(text({ needs: "import { flowChart } from 'footprintjs';" }).includes("```ts\nimport { flowChart } from 'footprintjs';\n\nconst one = 1;\n```"));
  assert.ok(text({ needs: 'import a;', code: 'import b;' }).includes('```ts\nimport a;\nimport b;\n```'));
  assert.ok(text({}).includes('## What the run wrote down\n\n- Write one = 1\n'));
  assert.ok(text({ told: false, title: 'What you get', lines: ['a', '  b'] }).includes('## What you get\n\n```text\na\n  b\n```'));
});

test('no script of a network is on the page, and nothing of a film is loaded before somebody plays it', () => {
  const read = (path) => readFileSync(new URL(`../src/by-feature/${path}`, import.meta.url), 'utf8');
  assert.match(read('Film.astro'), /<video[^>]* preload="none"/);
  assert.match(read('Share.astro'), /target="_blank" rel="noopener"/);
  assert.doesNotMatch(read('Share.astro') + read('Film.astro'), /<script[^>]* src=|<iframe/);
});

/** The parts of a page that the click on the button needs. */
async function clicked({ clipboard, press = {} }) {
  const heard = {};
  const label = { textContent: 'Copy for your agent' };
  const status = { textContent: '' };
  const link = { href: '/footPrint/features/fork.md', querySelector: () => label, addEventListener: (_, act) => { heard.click = act; } };
  const share = { querySelector: (what) => ({ '.copy': link, script: { textContent: JSON.stringify('# Fork </script>') }, '[role=status]': status })[what] };
  const before = Object.fromEntries(['document', 'location', 'navigator'].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const place = { href: 'here' };
  for (const [name, value] of Object.entries({ document: { querySelectorAll: () => [share] }, location: place, navigator: { clipboard } })) Object.defineProperty(globalThis, name, { value, configurable: true });
  try {
    await import(`${new URL('../src/by-feature/copy.ts', import.meta.url).href}?${Math.random()}`);
    let kept = false;
    await heard.click({ preventDefault: () => { kept = true; }, ...press });
    return { kept, says: label.textContent, heard: status.textContent, place: place.href };
  } finally {
    for (const [name, one] of Object.entries(before)) if (one) Object.defineProperty(globalThis, name, one); else delete globalThis[name];
  }
}
test('a click copies the text and says so, and stays a link where it cannot', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const copied = [];
  const works = { writeText: async (text) => { copied.push(text); } };
  assert.deepEqual(await clicked({ clipboard: works }), { kept: true, says: 'Copied. Paste it to your agent', heard: 'Copied. Paste it to your agent', place: 'here' });
  assert.deepEqual(copied, ['# Fork </script>']);
  const untouched = { kept: false, says: 'Copy for your agent', heard: '', place: 'here' };
  assert.deepEqual(await clicked({ clipboard: undefined }), untouched);
  assert.deepEqual(await clicked({ clipboard: works, press: { metaKey: true } }), untouched);
  assert.deepEqual(await clicked({ clipboard: { writeText: async () => { throw new Error('not allowed'); } } }), { ...untouched, kept: true, place: '/footPrint/features/fork.md' });
});
