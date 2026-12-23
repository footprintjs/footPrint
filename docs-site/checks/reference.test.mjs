/** The reference: from the JSON that TypeDoc writes to the pages. A small library, made here, stands for a real one. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { register } from '../../node_modules/tsx/dist/esm/api/index.mjs';

register({ tsconfig: fileURLToPath(new URL('../tsconfig.pages.json', import.meta.url)) });
const core = (file) => import(new URL(`../src/reference/core/${file}.ts`, import.meta.url).href);
const [{ readBook }, { outline }, { print, plain, list }, { typeWriter }, { markdown, firstSentence }, { pageOf, lineOf }, { toMarkdown }, { nameFinder }, { usesOf, imported }, { doorPage, everything, named }] =
  await Promise.all(['book', 'outline', 'print', 'type', 'comment', 'page', 'write', 'names', 'uses', 'door'].map(core));

// --- a small library, as TypeDoc describes one
let ids = 0;
const say = (text) => ({ summary: [{ kind: 'text', text }] });
const node = (name, kind, more = {}) => ({ id: ++ids, name, kind, ...more });
const basic = (name) => ({ type: 'intrinsic', name });
const to = (target, name, typeArguments) => ({ type: 'reference', target, name, typeArguments });
const call = (name, parameters, type, more = {}) => node(name, 4096, { parameters, type, ...more });
const given = (name, type, more = {}) => node(name, 32768, { type, ...more });
function library() {
  ids = 0;
  const Policy = node('Policy', 256, { comment: say('How often to try. Once is enough for most.'), children: [node('times', 1024, { type: basic('number'), comment: say('At least 1.'), flags: { isReadonly: true } })] });
  const Runner = node('Runner', 128, {
    comment: say('Runs things.'), sources: [{ fileName: 'runner.ts', line: 7 }],
    children: [
      node('constructor', 512, { signatures: [call('Runner', [given('policy', to(Policy.id, 'Policy'), { comment: say('The rules.') })], to(0, 'Runner'))] }),
      node('run', 2048, { signatures: [call('run', [], basic('string'), { comment: say('Runs it.') })] }),
      node('attachAll', 2048, { signatures: [call('attachAll', [], basic('void'))] }),
    ],
  });
  const run = node('runner', 64, { signatures: [call('runner', [given('policy', to(Policy.id, 'Policy'), { flags: { isOptional: true } })], to(Runner.id, 'Runner'))] });
  const text = { type: 'reference', name: 'Outside', target: { packageName: 'other', packagePath: 'dist/types/a.d.ts', qualifiedName: 'Outside' } };
  const Late = node('Late', 128, { extendedTypes: [to(Runner.id, 'Runner')], children: [node('run', 2048, { inheritedFrom: to(Runner.children[1].id, 'Runner.run'), signatures: [call('run', [], basic('string'))] }), node('own', 1024, { type: text }), node('lost', 1024, { type: basic('string'), inheritedFrom: { type: 'reference', target: -1, name: 'Hidden.lost' } })] });
  return {
    schemaVersion: '2.0', name: 'small', packageVersion: '1.2.3',
    children: [
      node('small', 2, { comment: say('The main door.'), children: [Policy, Runner, run] }),
      node('small/more', 2, { children: [Late, node('Runner', 4194304, { target: Runner.id })] }),
    ],
  };
}
const book = readBook(library());
const entry = (at) => book.entries.find((one) => one.at === at) ?? assert.fail(`no ${at}`);
const href = (at, anchor) => `/x/${at}/${anchor ? `#${anchor}` : ''}`;
const site = { book, href, foreign: ({ qualifiedName }) => `https://other.dev/${qualifiedName}`, source: (file, line) => ({ title: `${file}, ${line}`, href: `https://code/${file}#L${line}` }), uses: () => [], mark: () => undefined };
const text = (at, rich = false) => toMarkdown(pageOf(entry(at), site), { rich });

test('the core of the reference knows no site and no library', () => {
  const folder = new URL('../src/reference/core/', import.meta.url);
  const files = readdirSync(folder).filter((file) => file.endsWith('.ts'));
  assert.ok(files.length > 8);
  for (const file of files) {
    const code = readFileSync(new URL(file, folder), 'utf8');
    for (const [, from] of code.matchAll(/^(?:import|export)\b[^;]*?\bfrom '([^']+)'|\bimport\(/gm)) assert.match(from, /^\.\/\w+\.ts$/, `${file} imports ${from}`);
    assert.doesNotMatch(code, /foot(?:print|trace)/i, file);
  }
});

test('a name has the address of its door and its kind, so two names that differ only in their capitals have two pages', () => {
  assert.deepEqual(book.entries.map(({ at }) => at), ['small/interfaces/Policy', 'small/classes/Runner', 'small/functions/runner', 'small/more/classes/Late']);
  assert.deepEqual(book.doors[1].again.map(({ at }) => at), ['small/classes/Runner']);
  const twice = library();
  twice.children[0].children.push(node('policy', 256));
  assert.throws(() => readBook(twice), /same address/);
});

test('the build stops when TypeDoc writes something that the reference cannot read', () => {
  assert.throws(() => readBook({ ...library(), schemaVersion: '3.0' }), /schema 3\.0/);
  const strange = library();
  strange.children[0].children.push(node('Space', 4));
  assert.throws(() => readBook(strange), /no page for its kind/);
  const lost = library();
  lost.children[1].children.push(node('Gone', 4194304, { target: 9999 }));
  assert.throws(() => readBook(lost), /no door has it first/);
});

test('a heading has the anchor that the page gives it, also when it is there twice', () => {
  const page = node('Two', 256, { children: [node('methods', 1024, { type: basic('string') }), node('go', 2048, { signatures: [call('go', [], basic('void'))] }), node('$emit', 2048, { signatures: [call('$emit', [], basic('void'))] })] });
  assert.deepEqual(outline(page).map(({ title, anchor }) => `${title} ${anchor}`), ['Methods methods', 'go() go', '$emit() emit', 'Properties properties', 'methods methods-1']);
});

test('a type goes on one line when it fits, and else one part to a line', () => {
  const doc = list('(', ['first: string', 'second: number'], ')');
  assert.equal(plain(print(doc, 40)), '(first: string, second: number)');
  assert.equal(plain(print(doc, 20)), '(\n  first: string,\n  second: number,\n)');
});

test('a type is written as TypeScript writes it', () => {
  const write = typeWriter(() => undefined);
  const one = (type) => plain(print(write.of(type), Infinity));
  const union = { type: 'union', types: [{ type: 'literal', value: "it's" }, { type: 'literal', value: null }] };
  const arrow = { type: 'reflection', declaration: node('__type', 65536, { signatures: [call('__type', [given('a', basic('string'), { flags: { isOptional: true } })], basic('void'))] }) };
  assert.equal(one(union), "'it\\'s' | null");
  assert.equal(one({ type: 'array', elementType: union }), "('it\\'s' | null)[]");
  assert.equal(one(arrow), '(a?: string) => void');
  assert.equal(one({ type: 'union', types: [arrow, basic('string')] }), '((a?: string) => void) | string');
  assert.equal(one({ type: 'typeOperator', operator: 'keyof', target: { type: 'reference', name: 'T', refersToTypeParameter: true, target: 1 } }), 'keyof T');
  assert.throws(() => one({ type: 'new kind' }), /No text for a type/);
});

test('the page of a class: what it is for, how to make one, its methods, and where it is in the code', () => {
  const page = text('small/classes/Runner');
  assert.match(page, /^Class from `small`\n\nRuns things\.\n\n```ts\nimport \{ Runner \} from 'small';\n```/);
  assert.match(page, /## Constructor\n\n### `new Runner\(\)`\n\n```ts\nRunner\(policy: Policy\): Runner\n```/);
  assert.match(page, /- `policy`: `Policy`\. The rules\./);
  assert.match(page, /### `run\(\)`\n\n```ts\nrun\(\): string\n```\n\nRuns it\./);
  assert.match(page, /In the code: \[runner\.ts, 7\]\(https:\/\/code\/runner\.ts#L7\)/);
  assert.match(page, /Not the same: the function \[`runner\(\)`\]\(\/x\/small\/functions\/runner\/\)/);
});

test('a type is imported as a type, and a type in a signature leads to its page', () => {
  assert.match(text('small/interfaces/Policy'), /import type \{ Policy \}/);
  const rich = text('small/functions/runner', true);
  assert.match(rich, /<a href="\/x\/small\/interfaces\/Policy\/">Policy<\/a>/);
  assert.match(rich, /<span class="ref-note">optional<\/span>/);
});

test('a member that comes from another name leads there, and one from a name that no door hands out is told here', () => {
  const page = text('small/more/classes/Late');
  assert.match(page, /## Inherited\n\nFrom \[`Runner`\]\(\/x\/small\/classes\/Runner\/\): \[`run`\]\(\/x\/small\/classes\/Runner\/#run\)\./);
  assert.match(page, /### `lost`/);
  assert.match(text('small/more/classes/Late', true), /<a href="https:\/\/other\.dev\/Outside">Outside<\/a>/);
});

test('nothing in a type can end the element around it or turn into Markdown', () => {
  const [words] = [[{ text: '<b>_x_</b> `y` {z}\n\n*' }]];
  const html = toMarkdown([{ is: 'shape', words }], { rich: true });
  assert.doesNotMatch(html.replace(/<\/?(?:pre|code|span|wbr|br)\b[^>]*>/g, ''), /[<>{}`*_]/);
  assert.ok(!html.trim().includes('\n'), 'an empty line would end the block');
});

test('the plain text has no mark that only HTML needs', () => {
  const block = [{ is: 'text', text: 'A Box&lt;T> of it' }];
  assert.equal(toMarkdown(block, { rich: false }), 'A Box<T> of it\n');
  assert.equal(toMarkdown(block, { rich: true }), 'A Box&lt;T> of it\n');
});

test('a comment keeps its code, loses its headings, and has a first sentence', () => {
  const comment = say('# Title\nUse `a. B` and e.g. This one. Then more.');
  assert.equal(markdown(comment.summary, () => undefined), '**Title**\nUse `a. B` and e.g. This one. Then more.');
  assert.equal(firstSentence(say('run — starts `a. B` now. More.'), 'run'), 'Starts `a. B` now.');
  assert.equal(markdown([{ kind: 'inline-tag', tag: '@link', text: 'Policy', target: 4 }], (id) => `/p${id}`), '[`Policy`](/p4)');
  assert.equal(markdown([{ kind: 'text', text: 'A <T> of it' }], () => undefined), 'A &lt;T> of it');
});

test('a function without a comment says what it returns, and nothing more', () => {
  assert.equal(lineOf(entry('small/functions/runner')), 'Returns `Runner`.');
  assert.equal(lineOf(entry('small/interfaces/Policy')), 'How often to try.');
  assert.equal(lineOf(entry('small/more/classes/Late')), '');
});

test('a piece of code in a text is a link only when it can mean one thing', () => {
  const find = nameFinder(book, { main: ['Runner'], words: { executor: 'Runner' } });
  const at = (code) => { const place = find(code); return place && `${place.entry.name}${place.anchor ? `#${place.anchor}` : ''}`; };
  assert.equal(at('Policy'), 'Policy');
  assert.equal(at('new Runner(policy)'), 'Runner');
  assert.equal(at('runner()'), 'runner');
  assert.equal(at('executor.run()'), 'Runner#run');
  assert.equal(at('Policy.times'), 'Policy#times');
  assert.equal(at('.run()'), 'Runner#run');
  assert.equal(at('attachAll'), 'Runner#attachall');
  for (const word of ['run', 'times', 'a + b', 'npm install', 'Policy.nothing', 'other.run()', 'constructor']) assert.equal(at(word), undefined, word);
  assert.throws(() => nameFinder(book, { main: ['Nobody'], words: {} }), /Nobody is not one name/);
});

test('a guide is under the names that it uses, the ones that use a name most first', () => {
  assert.deepEqual([...imported("import type { A, type B as C } from 'x';\nimport d, { E } from \"y\";")], ['x A', 'x B', 'y E']);
  const find = nameFinder(book, { main: ['Runner'], words: {} });
  const texts = [
    { title: 'Little', href: '/little', text: 'Take a `Policy`.' },
    { title: 'Much', href: '/much', text: "`Policy`, `Policy` and\n```ts\nimport { Runner } from 'small/more';\nconst a = `Policy`;\n```" },
    { title: 'Other', href: '/other', text: "import { Policy } from 'elsewhere';" },
  ];
  const uses = usesOf(texts, book.entries, ({ name, door }) => (name === 'Runner' ? ['small', 'small/more'] : [door]), find);
  assert.deepEqual(uses(entry('small/interfaces/Policy'), 5).links.map(({ title }) => title), ['Much', 'Little']);
  assert.deepEqual(uses(entry('small/interfaces/Policy'), 1), { links: [{ title: 'Much', href: '/much' }], more: 1 });
  assert.deepEqual(uses(entry('small/classes/Runner'), 5).links.map(({ title }) => title), ['Much']);
  const code = (title, body) => ({ title, href: title, text: `import { runner } from 'small';\n${body}` });
  const examples = usesOf([code('Once', 'runner(); a.runner(); runners();'), code('Long', `runner(); runner(); runner(); ${'other(); '.repeat(99)}`), code('Twice', 'runner(); runner();')], book.entries, ({ door }) => [door]);
  assert.deepEqual(examples(entry('small/functions/runner'), 5).links.map(({ title }) => title), ['Twice', 'Once', 'Long']);
});

test('a door lists all that it hands out, also a name that lives at another door', () => {
  const page = doorPage(book.doors[1], ['Runner'], site);
  assert.match(page, /- \[`Runner`\]\(\/x\/small\/classes\/Runner\/\) Runs things\. Its home is `small`\./);
  assert.match(page, /import \{ Runner \} from 'small\/more';/);
  assert.deepEqual(named(book.doors[0], ['runner', 'nothing', 'Policy']).map(({ name }) => name), ['runner', 'Policy']);
  const all = everything(book, () => 'What it is for.', (at) => `https://x/${at}.md`);
  for (const { title, at } of book.entries) assert.ok(all.includes(`- [${title}](https://x/${at}.md): `), title);
});

// --- the reference of footprintjs itself. It needs api-docs.json: `npm run docs` in the root.
const [{ linkedNames, oldAddresses, quiet }, { isEngineDoor, namesOf, reference, rows }, { pages }] = await Promise.all(['build', 'site', 'pages'].map((file) => import(new URL(`../src/reference/${file}.ts`, import.meta.url).href)));

test('every name that the import map shows has a page', () => {
  const doors = rows.filter(({ door }) => isEngineDoor(door));
  assert.ok(doors.length > 10);
  for (const row of doors) for (const { name, href: to } of namesOf(row)) assert.ok(to, `${row.door} ${name}`);
});

test('each name has a plain text, and a link in it works outside the site', () => {
  const texts = pages().filter(({ text }) => text);
  assert.equal(texts.length, reference().book.entries.length);
  for (const { id, text } of texts) for (const [, link] of text.replace(/^( *)```[\s\S]*?^\1```/gm, '').matchAll(/\]\((?!#)([^)\s]+)\)/g)) assert.match(link, /^https:\/\//, id);
});

test('no page lists two examples or two guides with one title', () => {
  const { book, uses } = reference();
  for (const entry of book.entries) for (const { kind, links } of uses(entry)) assert.equal(new Set(links.map(({ title }) => title)).size, links.length, `${entry.at} ${kind}`);
});

test("TypeDoc's addresses lead to the new pages", () => {
  const old = new Map(oldAddresses());
  assert.equal(old.get('modules/footprintjs_recorders.html'), '/footPrint/api/footprintjs/recorders/');
  assert.equal(old.get('functions/footprintjs.flowChart.html'), '/footPrint/api/footprintjs/functions/flowChart/');
  assert.equal(old.get('interfaces/footprintjs_recorders.AttemptMetricRef.html'), '/footPrint/api/footprintjs/recorders/interfaces/AttemptMetricRef/');
  assert.equal(old.size, reference().book.entries.length + reference().book.doors.length);
});

test('the search hears the title of a page of the reference, and its text only softly', () => {
  const page = '<main data-pagefind-body class="a"><h1 id="_top" class="b">x</h1></main>';
  assert.equal(quiet(page, 'footprintjs'), '<main data-pagefind-body data-pagefind-weight="0.1" class="a"><h1 id="_top" data-pagefind-weight="10" class="b">x</h1></main>');
  assert.match(quiet(page, 'footprintjs/advanced'), /<h1 id="_top" data-pagefind-weight="5"/);
  assert.throws(() => quiet('<main><h1 id="_top">x</h1></main>', 'footprintjs'), /no main part/);
});

test('a section links a name once, and never inside a link, a heading or a block of code, and never to its own page', () => {
  const [plugin, parents, links] = [linkedNames(), new Map(), []];
  const at = (path) => ({
    fileURL: new URL(`file:///site/src/content/docs/${path}`), parent: (one) => parents.get(one), textContent: (one) => one.text,
    wrapNode: (one, link) => links.push(`${one.text} ${link.properties.href}`),
  });
  const visit = (tagName, text, inside, path = 'guides/a.mdx') => { const one = { type: 'element', tagName, text }; if (inside) parents.set(one, { type: 'element', tagName: inside }); plugin.element.visit(one, at(path)); };
  plugin.before();
  visit('code', 'decide()', 'p');
  visit('code', 'decide()', 'p');
  for (const closed of ['a', 'pre', 'h2']) visit('code', 'select()', closed);
  visit('code', 'npm install', 'p');
  visit('h2', 'Next');
  visit('code', 'decide()', 'p');
  visit('code', 'flowChart()', 'p', 'api/footprintjs/functions/flowChart.md');
  const link = 'decide() /footPrint/api/footprintjs/functions/decide/';
  assert.deepEqual(links, [link, link]);
});
