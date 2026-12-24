/** The reference: from the JSON that TypeDoc writes to the pages. A small library, made here, stands for a real one. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createSatteriMarkdownProcessor } from '@astrojs/markdown-satteri';
import { fromHtml } from 'hast-util-from-html';
import { register } from '../../node_modules/tsx/dist/esm/api/index.mjs';

register({ tsconfig: fileURLToPath(new URL('../tsconfig.pages.json', import.meta.url)) });
const core = (file) => import(new URL(`../src/reference/core/${file}.ts`, import.meta.url).href);
const [{ readBook }, { outline }, { print, plain, list }, { typeWriter }, { markdown, firstSentence, opening }, { pageOf, lineOf }, { toMarkdown }, { nameFinder }, { usesOf, imported }, { doorPage, everything, named }] =
  await Promise.all(['book', 'outline', 'print', 'type', 'comment', 'page', 'write', 'names', 'uses', 'door'].map(core));

const { stranger } = await import(new URL('../src/reference/guard.ts', import.meta.url).href);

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
      node('constructor', 512, { signatures: [node('Runner', 16384, { type: to(0, 'Runner'), parameters: [given('policy', to(Policy.id, 'Policy'), { comment: say('The rules.') })] })] }),
      node('run', 2048, { signatures: [call('run', [], basic('string'), { comment: say('Runs it.') })] }),
      node('attachAll', 2048, { signatures: [call('attachAll', [], basic('void'))] }),
    ],
  });
  const run = node('runner', 64, { signatures: [call('runner', [given('policy', to(Policy.id, 'Policy'), { flags: { isOptional: true } })], to(Runner.id, 'Runner'))] });
  const text = { type: 'reference', name: 'Outside', target: { packageName: 'other', packagePath: 'dist/types/a.d.ts', qualifiedName: 'Outside' } };
  const Late = node('Late', 128, { comment: say('Runs later.'), extendedTypes: [to(Runner.id, 'Runner')], children: [node('run', 2048, { inheritedFrom: to(Runner.children[1].id, 'Runner.run'), signatures: [call('run', [], basic('string'))] }), node('own', 1024, { type: text }), node('lost', 1024, { type: basic('string'), inheritedFrom: { type: 'reference', target: -1, name: 'Hidden.lost' } })] });
  return {
    schemaVersion: '2.0', name: 'small', packageVersion: '1.2.3',
    children: [
      node('small', 2, { comment: say('The main door.'), children: [Policy, Runner, run] }),
      node('small/more', 2, { children: [Late, node('Engine', 4194304, { target: Runner.id }), node('Policy', 4194304, { target: Policy.id })] }),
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
  assert.deepEqual(book.doors[1].again.map(({ name, entry: { at } }) => `${name} ${at}`), ['Engine small/classes/Runner', 'Policy small/interfaces/Policy']);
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
  assert.match(page, /## Constructor\n\n### `new Runner\(\)`\n\n```ts\nnew Runner\(policy: Policy\): Runner\n```/);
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

const processor = await createSatteriMarkdownProcessor({});
/** What a browser makes of it: every element with its attributes, and all the text. */
async function shown(source) {
  const [elements, words] = [[], []];
  const walk = (one) => {
    if (one.type === 'text') words.push(one.value);
    if (one.type === 'element') elements.push(`${one.tagName}${one.properties.href === undefined ? '' : ` ${one.properties.href}`}`);
    if (one.type === 'comment') elements.push('comment');
    for (const child of one.children ?? []) walk(child);
  };
  walk(fromHtml((await processor.render(source)).code, { fragment: true }));
  return { elements, words: words.join('') };
}

test('a type looks on the page as it does in the code', async () => {
  const type = `<b>_x_</b> \`y\` {z} "a" 'b' -- ... [c](d) ~~e~~ | f \\ & &lt;`;
  const { elements, words } = await shown(toMarkdown([{ is: 'shape', words: [{ text: `${type}\n\n* g` }] }], { rich: true }));
  assert.equal(words.trim(), `${type}* g`);
  assert.deepEqual([...new Set(elements)].sort(), ['br', 'code', 'pre', 'span', 'wbr'].filter((one) => elements.includes(one)));
  const item = await shown(toMarkdown([{ is: 'items', items: [{ name: "it's", types: [[{ text: type }]], notes: ['default `<img src=x>`'], text: '' }] }], { rich: true }));
  assert.ok(item.words.includes(type) && item.words.includes("it's") && item.words.includes('<img src=x>'), item.words);
  assert.ok(!item.elements.includes('img') && !item.elements.includes('b'));
  const linked = toMarkdown([{ is: 'shape', words: [{ text: 'a', to: '/a"><img src=x>' }] }], { rich: true });
  assert.ok((await shown(linked)).elements.includes('a /a"><img src=x>'), linked);
});

test('a comment cannot put anything on the page but words, code and links to pages', async () => {
  const text = (value) => ({ kind: 'text', text: value });
  const code = (value) => ({ kind: 'code', text: value });
  const link = (label, target) => ({ kind: 'inline-tag', tag: '@link', text: label, target });
  const run = 'javascript:alert(1)';
  const hostile = {
    'HTML in the words': [text('A <img src=x onerror=alert(1)> and <script>alert(1)</script> and <!-- x')],
    'HTML after a new line': [text('A\n<svg onload=alert(1)>\n\n<iframe src=x>')],
    'a lone ` before a piece of code': [text('odd ` tick, '), code('`<img src=x>`'), text(' end')],
    'a ` that has its \\ already': [text('odd \\` tick, '), code('`<img src=x>`'), text(' end')],
    'a ` after two \\': [text('odd \\\\` tick, '), code('`<img src=x>`'), text(' end')],
    'an address that runs': [text(`[x](${run}) and [x]( <${run}>) and [x](\n${run}) and [x](JaVaScRiPt:alert(1)) and [x](data:text/html,x)`)],
    'an address that runs, after a \\': [text(`[x\\](${run}) and [x\\\\](${run}) and [x\\\\\\](${run})`)],
    'an address in another place': [text(`[x] and [y] and [z]\n\n[x]: ${run}\n> [y]: ${run}\n\n- [z\\\\]: <${run}>`)],
    'an address in <>': [text(`<${run}>`)],
    'a < and what comes after it from a {@link}': [text('<'), link('img src=x onerror=alert(1)'), text('> and <'), link('b'), text('>')],
    'a link whose words and address have an empty {@label} between them': [text('[x]'), link(''), text(`(${run})`)],
    'a \\ before a piece of code': [text('a \\'), link('b'), text(' c \\'), code('`<img src=x>`')],
    'code that has a list in it': [text('a '), code('`x\n- <img src=x>`'), text(' b '), code('`y\n\n<img src=x>`')],
    'the words of a link': [link('<img src=x>', '/a'), link('a](/b) ` [', '/a'), link(`a\\](${run})`, '/a'), link('Foo <img src=x> bar')],
    'the address of a link': [link('x', run), link('x', 'data:text/html,x'), link('x', `/a) [y](${run}`), link('x', '/a <b>')],
  };
  for (const [name, parts] of Object.entries(hostile)) {
    const { elements } = await shown(markdown(parts, () => undefined));
    for (const one of elements) assert.match(one, /^(?:p|code|ul|li|blockquote|a \/a)$/, name);
  }
  // What a comment may have.
  assert.deepEqual((await shown(markdown([text('Array\\<T\\> and <https://a.dev/x> and a[0] and 1 < 2')], () => undefined))), { elements: ['p', 'a https://a.dev/x'], words: 'Array<T> and https://a.dev/x and a[0] and 1 < 2\n' });
  assert.throws(() => markdown([{ kind: 'new kind', text: 'x' }], () => undefined), /"x", a new kind/);
  const { elements } = await shown(markdown([text('A [guide](https://a.dev/b), [one](#c), **much** and [d].\n\n[d]: /e\n\n- a list')], () => undefined));
  assert.deepEqual(elements, ['p', 'a https://a.dev/b', 'a #c', 'strong', 'a /e', 'ul', 'li']);
});

test('what a comment cannot have here is shown as it is written, and stops nothing', async () => {
  const text = (value) => ({ kind: 'text', text: value });
  const path = (value) => ({ kind: 'relative-link', text: value });
  for (const [written, elements, parts] of [
    ['An ![image](https://a.dev/x.png)', ['p', 'a https://a.dev/x.png']],
    ['See [^1].\n\n[^1]: https://a.dev', ['p', 'p', 'a https://a.dev']],
    ['- [ ] one\n- [x] two', ['ul', 'li', 'li']],
    [':::note\nOne.\n:::', ['p']],
    [':::tip[A title]\nOne.\n:::', ['p']],
    ['A [guide](../x.md)', ['p'], [text('A [guide]('), path('../x.md'), text(')')]],
    ['list[i](x) and _a_', ['p', 'em'], [text('list[i]('), path('x'), text(') and _a_')]],
  ]) {
    const source = markdown(parts ?? [text(written)], () => undefined);
    const { code } = await processor.render(source);
    const page = await shown(source);
    assert.equal(stranger(code), undefined, written);
    assert.deepEqual(page.elements, elements, written);
    const plainly = written.replace(/^- /gm, '').replaceAll('_a_', 'a').replace(/(?<=!)\[image\]\(.*\)/, 'image').replace(/\s+/g, '');
    assert.equal(page.words.replace(/\s+/g, ''), plainly, written);
    assert.equal(markdown(parts ?? [text(written)], () => undefined, true), written);
  }
});

test('a note in a frame is not begun by a comment', () => {
  // Only Starlight makes a frame of it, so the words themselves are looked at.
  assert.equal(markdown([{ kind: 'text', text: ':::note\nOne.\n:::' }], () => undefined), '\\:::note\nOne.\n\\:::');
});

test('a page with anything else than our elements stops the build', () => {
  const loose = 'an element that does not end, or an end without its beginning';
  for (const [html, found] of Object.entries({
    '<p>a <img src=x></p>': '<img>', '<p>a <script>x</script></p>': '<script>', '<script src="/footPrint/_astro/ec.x.js">x</script>': '<script>', '<script src="https://a.dev/_astro/ec.x.js"></script>': '<script>',
    '<iframe src="/a"></iframe>': '<iframe>', '<style>a{}</style>': '<style>', '<link rel="stylesheet" href="/a.css">': '<link>', '<b onclick="x()">a</b>': '<b onClick>',
    '<a href="javascript:x()">a</a>': '<a href="javascript:x()">', '<a href=" JAVASCRIPT:x()">a</a>': '<a href=" JAVASCRIPT:x()">', '<svg><a xlink:href="javascript:x()">a</a></svg>': '<a xLinkHref="javascript:x()">',
    '<svg><animate href="#a"/></svg>': '<animate>', 'a <!-- b -->': 'a comment of HTML', '<form action="/a"></form>': '<form>',
    '<button formaction="javascript:x()">a</button>': '<button formAction="javascript:x()">', '<p>a</p><body onload="x()">b': '<body onLoad>', '<html onclick="x()">b': '<html onClick>', '<body class="a">b': '<body className>',
    '<p>a</p></main><p>b</p>': loose, "<p>a</p><p title='b": loose, '<p>a</p><!-- b': loose, 'a</main><footer>b': loose, 'a</main><footer></footer><p>b': loose, '</body>a': undefined,
  })) assert.equal(stranger(html), found, html);
  assert.equal(stranger('<pre><code><mark>a</mark><ins>b</ins></code></pre>'), undefined);
  assert.equal(stranger('<p class="a">a <a href="/b">b</a> <code>c</code></p><script type="module" src="/footPrint/_astro/ec.a1.js"></script><link rel="stylesheet" href="/footPrint/_astro/ec.b2.css">'), undefined);
});

test('a list that is too long says how many more there are', () => {
  const links = [{ title: 'A', href: '/a' }];
  assert.equal(toMarkdown([{ is: 'links', title: 'Guides', links, more: 7 }], { rich: false }), '**Guides:**\n\n- [A](/a)\n- and 7 more\n');
  assert.doesNotMatch(toMarkdown([{ is: 'links', title: 'Guides', links, more: 0 }], { rich: false }), /more/);
});

test('a parameter is optional when a call can do without it, and not when another way to call it names it otherwise', () => {
  const [one, two] = [given('path', basic('string')), given('paths', basic('string'))];
  const read = node('read', 64, { signatures: [call('read', [one], basic('void')), call('read', [two, given('limit', basic('number'))], basic('void'))] });
  const small = readBook({ schemaVersion: '2.0', name: 'a', children: [node('a', 2, { children: [read] })] });
  const { items } = pageOf(small.entries[0], { ...site, book: small }).find(({ is }) => is === 'items');
  assert.deepEqual(items.map(({ name, notes }) => [name, ...notes]), [['path'], ['paths'], ['limit', 'optional']]);
});

test('the plain text says a comment as the code does', () => {
  const parts = [{ kind: 'text', text: "A Box<T> of it, isn't it" }];
  assert.equal(markdown(parts, () => undefined), "A Box&lt;T> of it, isn't it");
  assert.equal(markdown(parts, () => undefined, true), "A Box<T> of it, isn't it");
});

/** As TypeDoc does it: what stands in ` is a piece of its own. */
const parts = (text) => text.split(/(`[^`]*`)/).filter(Boolean).map((one) => ({ kind: one.startsWith('`') ? 'code' : 'text', text: one }));
test('a comment keeps its code, loses its headings, and has a first sentence', () => {
  const first = (text, name) => firstSentence({ summary: parts(text) }, name);
  assert.equal(markdown(parts('# Title\nUse `a. B` and e.g. This one. Then more.'), () => undefined), '**Title**\nUse `a. B` and e.g. This one. Then more.');
  assert.equal(first('Use `a. B` and e.g. This one. Then more.'), 'Use `a. B` and e.g. This one.');
  assert.equal(first('run — starts `a. B` now. More.', 'run'), 'Starts `a. B` now.');
  assert.equal(first('`run()` - starts. More.', 'run'), 'Starts.');
  assert.equal(first('$run.a\\b — starts. More.', '$run.a\\b'), 'Starts.');
  assert.equal(first('[KEY] — starts. More.', '[KEY]'), 'Starts.');
  assert.equal(first('K — starts. More.', '[KEY]'), 'K — starts.', 'another name');
  assert.equal(firstSentence({ summary: [{ kind: 'text', text: 'Odd ` tick ' }, { kind: 'code', text: '`<img src=x>. B`' }, { kind: 'text', text: ' end. More.' }] }), 'Odd \\` tick `<img src=x>. B` end.');
  assert.equal(markdown([{ kind: 'inline-tag', tag: '@link', text: 'Policy', target: 4 }], (id) => `/p${id}`), '[`Policy`](/p4)');
  assert.equal(markdown([{ kind: 'text', text: 'A <T> of it' }], () => undefined), 'A &lt;T> of it');
});

test('a card takes as many sentences of the first paragraph as it has room for', () => {
  const comment = { summary: parts('Tries again. It waits first, e.g. 200 ms. Then it stops.\n\nNot this. Nor this.') };
  assert.equal(opening(comment, 200), 'Tries again. It waits first, e.g. 200 ms. Then it stops.');
  assert.equal(opening(comment, 41), 'Tries again. It waits first, e.g. 200 ms.');
  assert.equal(opening(comment, 40), 'Tries again.');
  // The first sentence stays whole.
  assert.equal(opening(comment, 3), 'Tries again.');
  assert.equal(opening({ summary: parts('`again` — tries once more. And then?') }, 99, 'again'), 'Tries once more. And then?');
  assert.equal(opening(undefined, 99), '');
});

test('a function without a comment says what it returns, and nothing more', () => {
  assert.equal(lineOf(entry('small/functions/runner')), 'Returns `Runner`.');
  assert.equal(lineOf(entry('small/interfaces/Policy')), 'How often to try.');
  assert.equal(lineOf(entry('small/more/classes/Late')), 'Runs later.');
  assert.equal(lineOf({ ...entry('small/classes/Runner'), node: { ...entry('small/classes/Runner').node, comment: undefined } }), '');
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
  assert.equal(at('attachAll()'), 'Runner#attachall');
  assert.equal(at('attachAll'), 'Runner#attachall');
  assert.equal(at('new Engine()'), 'Runner', 'the name that another door gives it');
  for (const word of ['run', 'times', 'a + b', 'npm install', 'Policy.nothing', 'other.run()', 'constructor', 'runner', 'Hidden']) assert.equal(at(word), undefined, word);
  // Two things have the method, so nobody can say which one is meant.
  const both = nameFinder(book, { main: ['Runner', 'Late'], words: {} });
  assert.equal(both('.run()'), undefined);
  assert.equal(both('.attachAll()')?.entry.name, 'Runner');
  // On the page of a name, its own members and parameters are meant.
  assert.equal(find('attachAll()', entry('small/classes/Runner')), undefined);
  assert.equal(find('policy()', entry('small/functions/runner')), undefined);
  assert.equal(find('Policy', entry('small/functions/runner'))?.entry.name, 'Policy');
  assert.throws(() => nameFinder(book, { main: ['Nobody'], words: {} }), /Nobody is not one name/);
});

test('a guide is under the names that it uses, the ones that use a name most first', () => {
  assert.deepEqual([...imported("import type { A, type B as C } from 'x';\nimport d, { E } from \"y\";")], ['x A', 'x B', 'y E']);
  const find = nameFinder(book, { main: ['Runner'], words: {} });
  const texts = [
    { title: 'Little', href: '/little', text: 'Take a `Policy`.' },
    { title: 'Much', href: '/much', text: "`Policy`, `Policy` and\n```ts\nimport { Engine } from 'small/more';\nconst a = `Policy`;\n```" },
    { title: 'Other', href: '/other', text: "import { Policy } from 'elsewhere';" },
    // Only what stands after a block of code, also in a list, is text.
    { title: 'Late', href: '/late', text: "\n```ts\nconst a = `runner()`;\n```\n\nThen `Late`.\n\n```ts\nconst b = `runner()`;\n```\n\n- In a list:\n\n  ```ts\n  const c = `runner()`;\n  ```\n" },
  ];
  const uses = usesOf(texts, book.entries, find);
  assert.deepEqual(uses(entry('small/interfaces/Policy'), 5).links.map(({ title }) => title), ['Much', 'Little']);
  assert.deepEqual(uses(entry('small/interfaces/Policy'), 1), { links: [{ title: 'Much', href: '/much' }], more: 1 });
  assert.deepEqual(uses(entry('small/classes/Runner'), 5).links.map(({ title }) => title), ['Much'], 'by the name of another door');
  assert.deepEqual(uses(entry('small/more/classes/Late'), 5).links.map(({ title }) => title), ['Late']);
  assert.deepEqual(uses(entry('small/functions/runner'), 5).links, []);
  const code = (title, body) => ({ title, href: title, text: `import { runner } from 'small';\n${body}` });
  const examples = usesOf([code('Once', 'runner(); a.runner(); runners();'), code('Long', `runner(); runner(); runner(); ${'other(); '.repeat(99)}`), code('Twice', 'runner(); runner();')], book.entries);
  assert.deepEqual(examples(entry('small/functions/runner'), 5).links.map(({ title }) => title), ['Twice', 'Once', 'Long']);
});

test('a door lists all that it hands out, also a name that lives at another door', () => {
  const page = doorPage(book.doors[1], ['Engine'], site);
  assert.match(page, /- \[`Engine`\]\(\/x\/small\/classes\/Runner\/\) Runs things\. Its home is `small`, where its name is `Runner`\./);
  assert.match(page, /- \[`Policy`\]\(\/x\/small\/interfaces\/Policy\/\) How often to try\. Its home is `small`\./);
  assert.match(page, /import \{ Engine \} from 'small\/more';/);
  assert.deepEqual(named(book.doors[0], ['runner', 'nothing', 'Policy']).map(({ name }) => name), ['runner', 'Policy']);
  const all = everything(book, () => 'What it is for.', (at) => `https://x/${at}.md`);
  for (const { title, at } of book.entries) assert.ok(all.includes(`- [${title}](https://x/${at}.md): `), title);
  assert.match(all, /- \[Engine\]\(https:\/\/x\/small\/classes\/Runner\.md\): The same as Runner in small\./);
});

// --- the reference of footprintjs itself. It needs api-docs.json: `npm run docs` in the root.
const [{ linkedNames, oldAddresses, quiet }, { isEngineDoor, namesOf, reference, rows }, { pages }] = await Promise.all(['build', 'site', 'pages'].map((file) => import(new URL(`../src/reference/${file}.ts`, import.meta.url).href)));

const { FEATURES } = await import(new URL('../src/by-feature/list.ts', import.meta.url).href);

test('every name that the import map shows has a page', () => {
  const doors = rows.filter(({ door }) => isEngineDoor(door));
  assert.ok(doors.length > 10);
  for (const row of doors) for (const { name, href: to } of namesOf(row)) assert.ok(to, `${row.door} ${name}`);
});

test('each name and each door has a plain text, and a link in it leads to something, also from outside the site', () => {
  const texts = pages().filter(({ text }) => text);
  const { book: { entries, doors } } = reference();
  assert.equal(texts.length, entries.length + doors.length);
  const there = new Set(texts.map(({ id }) => `${id}.md`));
  for (const { id, text } of texts) {
    assert.doesNotMatch(text.replace(/`[^`]*`/g, ''), /<\/?(?:div|span|p)\b/, id);
    for (const [, link] of text.replace(/^( *)```[\s\S]*?^\1```/gm, '').matchAll(/\]\((?!#)([^)\s]+)\)/g)) {
      assert.match(link, /^https:\/\//, id);
      const [, own] = /^https:\/\/footprintjs\.github\.io\/footPrint\/([^#]*)/.exec(link) ?? [];
      if (own?.endsWith('.md')) assert.ok(there.has(own), `${id} leads to ${own}, and there is none`);
      else if (own?.startsWith('features/')) assert.ok(FEATURES.some(({ slug }) => own === `features/${slug}/`), `${id} leads to ${own}, and there is none`);
      else if (own !== undefined) assert.ok(existsSync(new URL(`../src/content/docs/${own.replace(/\/$/, '')}.mdx`, import.meta.url)) || existsSync(new URL(`../src/content/docs/${own}index.mdx`, import.meta.url)), `${id} leads to ${own}, and there is none`);
    }
  }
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
