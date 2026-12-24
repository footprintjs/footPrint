/** Every page of the reference against the code: nothing that TypeDoc read may be lost or told wrongly. It needs api-docs.json: `npm run docs` in the root. */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Application } from '../../node_modules/typedoc/dist/index.js';
import ts from '../../node_modules/typescript/lib/typescript.js';
import { register } from '../../node_modules/tsx/dist/esm/api/index.mjs';

register({ tsconfig: fileURLToPath(new URL('../tsconfig.pages.json', import.meta.url)) });
const from = (file) => import(new URL(`../src/reference/${file}.ts`, import.meta.url).href);
const [{ readBook }, { pageOf }, { doorPage }, { plain }, { toMarkdown }, { default: referencePages, oldAddresses }, { forText, reference }, { onRequest }, { withReference }] =
  await Promise.all(['core/book', 'core/page', 'core/door', 'core/print', 'core/write', 'build', 'site', 'menu', 'pages'].map(from));
const file = (name) => fileURLToPath(new URL(name, import.meta.url));

// --- a library with every shape once, in TypeScript, read by the real TypeDoc
async function smallLibrary() {
  const { excludePrivate, excludeProtected, excludeInternal, excludeExternals, sortEntryPoints } = JSON.parse(readFileSync(file('../../typedoc.json'), 'utf8'));
  const app = await Application.bootstrap({
    excludePrivate, excludeProtected, excludeInternal, excludeExternals, sortEntryPoints,
    name: 'small', readme: 'none', entryPoints: [file('reference/first.ts'), file('reference/second.ts')], tsconfig: file('reference/tsconfig.json'), logLevel: 'Error',
  });
  return readBook(JSON.parse(JSON.stringify(app.serializer.projectToObject(await app.convert(), file('.')))));
}

test('a library with every shape once has the pages that a person has read and found right', async () => {
  const book = await smallLibrary();
  const site = {
    book, plain: true, uses: () => [], mark: () => undefined,
    href: (at, anchor) => `/${at}/${anchor ? `#${anchor}` : ''}`,
    foreign: ({ packageName, qualifiedName }) => `https://${packageName}/${qualifiedName}`,
    source: (name) => ({ title: name, href: `/code/${name}` }),
  };
  const pages = [...book.doors.map((door) => `# ${door.name}\n\n${doorPage(door, [], site)}`), ...book.entries.map((entry) => `# ${entry.title}\n\n${toMarkdown(pageOf(entry, site), { rich: false })}`)].join('\n---\n\n');
  const expected = file('reference/expected.md');
  // After a change that is meant: UPDATE=1 node --test checks/reference-pages.test.mjs, and read the difference before you commit it.
  if (process.env.UPDATE) writeFileSync(expected, pages);
  assert.equal(pages, readFileSync(expected, 'utf8'));
});

// --- the reference of footprintjs itself
const { book } = reference();
const site = forText(reference());
const all = book.entries.map((entry) => ({ entry, blocks: pageOf(entry, site) }));
const membersOf = (node) => node.children ?? node.type?.declaration?.children ?? [];
const isInherited = ({ inheritedFrom }) => inheritedFrom?.target >= 0;
const KIND = { constructor: 512, property: 1024, method: 2048, newSignature: 16384, accessor: 262144 };

test('each comment of the code is on its page', () => {
  /** Only letters and digits, because a page may set the same words in another way. */
  const words = (text) => text.replace(/^```\w*$/gm, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const said = (parts) => words(parts.map((part) => (part.kind === 'inline-tag' ? part.text.replace(/^import\(.*\)\./, '') : part.text)).join(''));
  let count = 0;
  const lost = [];
  for (const { entry, blocks } of all) {
    const page = words(toMarkdown(blocks, { rich: false }).replace(/\[`?([^\]]*?)`?\]\([^)\s]*\)/g, '$1'));
    const walk = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(walk);
      if (isInherited(node)) return;
      const { summary = [], blockTags = [], modifierTags = [] } = node.comment ?? {};
      for (const parts of [summary, ...blockTags.filter(({ tag }) => !['@category', '@group', '@module'].includes(tag)).map(({ content }) => content)])
        if (parts.length) { count++; if (!page.includes(said(parts))) lost.push(`${entry.at}, ${node.name}: ${said(parts)}`); }
      for (const tag of modifierTags) if (!page.toLowerCase().includes(words(tag.replace(/(?<=\p{Ll})(?=\p{Lu})/gu, ' ')).toLowerCase())) lost.push(`${entry.at}, ${node.name}: ${tag}`);
      for (const [key, value] of Object.entries(node)) if (key !== 'comment' && key !== 'sources') walk(value);
    };
    walk(entry.node);
  }
  assert.deepEqual(lost, []);
  assert.ok(count > 1500, `only ${count} comments`);
});

test('each shape and each type is TypeScript', () => {
  let count = 0;
  const check = (at, code) => {
    count++;
    const { parseDiagnostics } = ts.createSourceFile('x.ts', code, ts.ScriptTarget.Latest);
    assert.deepEqual(parseDiagnostics.map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, ' ')), [], `${at}\n${code}`);
  };
  for (const { entry, blocks } of all)
    for (const block of blocks) {
      if (block.is === 'shape') {
        const code = plain(block.words);
        const head = /^(?:abstract class|class|interface|type|const) \S+/.test(code);
        const [first, ...ways] = head ? code.split(/\n\n?(?=[(<]|new )/) : ['', code];
        if (first) check(entry.at, /^(?:abstract class|class|interface)/.test(first) ? `${first} {}` : /^type/.test(first) && membersOf(entry.node).length ? `${first} = {}` : `declare ${first}`);
        // A constructor has its name here, for the reader. TypeScript writes it without one.
        for (const way of ways) check(entry.at, /^(?:static|abstract) /m.test(way) ? `declare abstract class X { ${way} }` : `interface X { ${way.replace(/^new [\w$]+/gm, 'new ')} }`);
      }
      const types = block.is === 'facts' ? block.types : block.is === 'items' ? block.items.flatMap((item) => item.types) : [];
      for (const type of types) check(entry.at, `declare function f(): ${plain(type)};`);
    }
  assert.ok(count > 3000, `only ${count} shapes`);
});

test('a member says what the code says about it: static, abstract, optional, read only', () => {
  const seen = { static: 0, optionalMethod: 0, optionalField: 0, readonly: 0, new: 0 };
  for (const { entry, blocks } of all) {
    const members = membersOf(entry.node);
    for (const member of members.filter((one) => !isInherited(one))) {
      const { isStatic = false, isOptional = false, isAbstract = false, isReadonly = false } = member.flags ?? {};
      const at = blocks.findIndex((block) => block.is === 'heading' && block.level === 3 && block.title === (member.kind === KIND.method ? `${member.name}()` : member.name));
      const next = blocks[at + 1];
      const where = `${entry.at} ${member.name}`;
      if (member.kind === KIND.method) {
        const ways = plain(next.words).split(/\n(?=\S)/).filter((line) => !/^[)}\]>]/.test(line));
        assert.equal(ways.length, member.signatures.length, where);
        for (const way of ways) assert.ok(new RegExp(`^${isStatic ? 'static ' : ''}${isAbstract ? 'abstract ' : ''}${/^\w+$/.test(member.name) ? member.name : '\\S+?'}${isOptional ? '\\?' : ''}[(<]`).test(way), `${where}: ${way}`);
        seen.static += isStatic; seen.optionalMethod += isOptional;
      }
      if (member.kind === KIND.property || member.kind === KIND.accessor) {
        const { getSignature: get, setSignature: set } = member;
        const expected = { static: isStatic, abstract: isAbstract, 'read only': isReadonly || (!!get && !set), 'write only': !!set && !get, optional: isOptional };
        for (const [note, is] of Object.entries(expected)) assert.equal(next.notes.includes(note), is, `${where}: ${note}`);
        seen.optionalField += isOptional; seen.readonly += isReadonly;
      }
    }
    // In a type, `new` is the only word between what can be made and what can be called.
    const made = JSON.stringify(members.filter((one) => one.kind !== KIND.constructor && !isInherited(one)).concat(entry.node.type ?? [], entry.node.signatures ?? [])).split(`"kind":${KIND.newSignature},`).length - 1;
    seen.new += made;
    assert.ok((toMarkdown(blocks, { rich: false }).match(/\bnew (?=[(<])/g) ?? []).length >= made, `${entry.at} lost a new`);
  }
  assert.ok(Object.values(seen).every(Boolean), JSON.stringify(seen));
});

test('the code of a name is where its page says', () => {
  const lines = new Map();
  for (const { entry, blocks } of all) {
    const { link } = blocks.find(({ is }) => is === 'source') ?? {};
    assert.ok(link, entry.at);
    const [, path, line] = /\/blob\/main\/(src\/.+)#L(\d+)$/.exec(link.href);
    if (!lines.has(path)) lines.set(path, readFileSync(file(`../../${path}`), 'utf8').split('\n'));
    assert.ok(lines.get(path)[line - 1].includes(entry.node.name) || /\bexport\b/.test(lines.get(path)[line - 1]), `${entry.at}: ${link.href}`);
  }
});

test('a name of the record library leads to its code, at the version that this library uses', () => {
  const { version } = JSON.parse(readFileSync(file('../../node_modules/foottrace/package.json'), 'utf8'));
  const links = all.flatMap(({ blocks }) => blocks.flatMap((block) => (block.words ?? block.types?.flat() ?? []).flatMap(({ to }) => (to?.includes('/foottrace/') ? [to] : []))));
  assert.ok(links.length > 50, `only ${links.length}`);
  for (const link of links) {
    const [, tag, path] = /^https:\/\/github\.com\/footprintjs\/foottrace\/blob\/v([^/]+)\/src\/([\w/-]+)\.ts$/.exec(link) ?? assert.fail(link);
    assert.equal(tag, version);
    // The package has no code, but what was made from it is in the same place.
    assert.ok(existsSync(file(`../../node_modules/foottrace/dist/types/${path}.d.ts`)), link);
  }
});

test('a word of our examples means the thing that it stands for', () => {
  const { find } = reference();
  const at = (code) => { const place = find(code); return place && `${place.entry.name}${place.anchor ? `#${place.anchor}` : ''}`; };
  const meant = {
    'executor.run()': 'FlowChartExecutor#run', 'executor.getSnapshot()': 'FlowChartExecutor#getsnapshot', 'chart.run()': 'RunnableFlowChart#run', 'scope.$emit()': 'ScopeMethods#emit', 'builder.addFunction()': 'FlowChartBuilder#addfunction',
    'addFunction()': 'FlowChartBuilder#addfunction', '.addDeciderFunction(...)': 'FlowChartBuilder#adddeciderfunction', 'attachRecorder()': undefined, 'RetryPolicy.attempts': 'RetryPolicy#attempts', 'decide()': 'decide',
    // More than one thing has a method `run` or `recorder`, and the others are ordinary words.
    '.run()': undefined, '.recorder(narrative())': undefined, attempts: undefined, attempt: undefined, debug: undefined, narrative: undefined, name: undefined, run: undefined,
  };
  assert.deepEqual(Object.fromEntries(Object.keys(meant).map((code) => [code, at(code)])), meant);
});

// --- the last step of the build
const built = () => {
  const dir = mkdtempSync(join(tmpdir(), 'reference-'));
  for (const { at } of [...book.entries, ...book.doors]) {
    mkdirSync(join(dir, 'api', at), { recursive: true });
    writeFileSync(join(dir, 'api', at, 'index.html'), '<main data-pagefind-body><h1 id="_top">x</h1></main>');
  }
  return dir;
};
const finish = (dir) => referencePages().hooks['astro:build:done']({ dir: pathToFileURL(`${dir}/`) });

test('the build weighs each page for the search, and an old address leads to the new one with its place on the page', () => {
  const dir = built();
  try {
    finish(dir);
    for (const { at } of [...book.entries, ...book.doors]) assert.match(readFileSync(join(dir, 'api', at, 'index.html'), 'utf8'), /data-pagefind-weight="0\.1".*data-pagefind-weight="(?:5|10)"/, at);
    for (const [old, to] of oldAddresses()) {
      const stub = readFileSync(join(dir, 'api', old), 'utf8');
      assert.ok(stub.includes(`location.replace("${to}"+location.hash)`) && stub.includes(`content="0;url=${to}"`) && stub.includes('content="noindex"'), old);
      assert.ok(readFileSync(join(dir, to.replace('/footPrint/', ''), 'index.html'), 'utf8'), old);
    }
  } finally { rmSync(dir, { recursive: true }); }
});

test('the build stops when the search has read the pages before they are weighed', () => {
  const dir = built();
  try {
    mkdirSync(join(dir, 'pagefind'));
    assert.throws(() => finish(dir), /must come before starlight/);
  } finally { rmSync(dir, { recursive: true }); }
});

test('the docs get each page with its look, its place in the search and its door, and none with something strange on it', async () => {
  const load = async (html) => {
    const stored = [];
    const context = { store: { set: (one) => stored.push(one) }, parseData: async ({ data }) => data, generateDigest: String, renderMarkdown: async () => ({ html }) };
    await withReference({ name: 'docs', load: async () => stored.push('the docs') }).load(context);
    return stored;
  };
  const [docs, ...stored] = await load('<p>a</p>');
  assert.equal(docs, 'the docs');
  assert.equal(stored.length, 1 + book.doors.length + book.entries.length);
  for (const { id, data } of stored) assert.ok(data.pagefind && data.head.some(({ attrs }) => attrs.href === '/footPrint/reference.css'), id);
  // The look keeps a < as a letter, and each page leads to its plain text.
  for (const { id, body } of stored.slice(1)) assert.ok(body.includes(`<a href="/footPrint/${id}.md">`), id);
  assert.match(stored.find(({ id }) => id.endsWith('/FilterOps')).body, /5 &lt; value &lt; 10/);
  for (const { id, body } of stored) if (id.split('/').length > 3) assert.equal(body.includes('Engine internals'), id.startsWith('api/footprintjs/advanced/'), id);
  await assert.rejects(load('<p>a<img src="x"></p>'), /The page api has <img>/);
});

test('on the page of a name, the menu marks its door, and only there', async () => {
  const marked = async (id) => {
    const link = (door) => ({ type: 'link', href: `/footPrint/api/${door}/`, attrs: {} });
    const sidebar = [{ type: 'group', entries: [link('footprintjs'), { type: 'group', entries: [link('footprintjs/recorders')] }] }];
    await onRequest({ locals: { starlightRoute: { id, sidebar } } }, () => undefined);
    const [first, { entries: [second] }] = sidebar[0].entries;
    return [first, second].filter(({ attrs }) => attrs['aria-current'] === 'true').map(({ href }) => href);
  };
  assert.deepEqual(await marked('api/footprintjs/recorders/functions/narrative'), ['/footPrint/api/footprintjs/recorders/']);
  assert.deepEqual(await marked('api/footprintjs/functions/decide'), ['/footPrint/api/footprintjs/']);
  assert.deepEqual(await marked('api/footprintjs'), []);
  assert.deepEqual(await marked('guides/patterns'), []);
});
