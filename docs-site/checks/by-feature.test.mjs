/** The docs by feature: one list makes the menu, the pages and their cards. These tests hold the list to the library, and the pages to the list. It needs api-docs.json: `npm run docs` in the root. */
import { logo } from '../src/signs/icons.ts';
import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { register } from '../../node_modules/tsx/dist/esm/api/index.mjs';

register({ tsconfig: fileURLToPath(new URL('../tsconfig.pages.json', import.meta.url)) });
const from = (path) => import(new URL(`../src/${path}`, import.meta.url).href);
const inside = (path) => fileURLToPath(new URL(`../src/${path}`, import.meta.url));
const [{ FEATURES, hrefOf, slugOf }, { cardOf, MOST }, { words }, { marked, breakable }, { featureOf, onRequest }, { featuresIn }, { reference }, { members }, { KINDS }] = await Promise.all(
  ['by-feature/list.ts', 'by-feature/cards.ts', 'by-feature/words.ts', 'by-feature/marked.ts', 'by-feature/guides.ts', 'by-feature/menu.ts', 'reference/site.ts', 'reference/core/outline.ts', 'kinds/kinds.ts'].map(from),
);
const { book, find, uses } = reference();
const cards = FEATURES.map(({ slug, api }) => ({ slug, cards: api.map(cardOf) }));
const optionsOf = ({ first, more }) => [...first, ...more];

// --- the list and the library

test('each card and each option says in a sentence or two what it does', () => {
  let count = 0;
  for (const { slug, cards: all } of cards) {
    for (const card of all) {
      for (const { name, line } of [card, ...optionsOf(card)]) {
        count += 1;
        const where = `${slug}: ${card.name}, ${name}: “${line}”`;
        assert.match(line, /[.!?]$/, `${where} is no sentence. Write one in the comment of the code, and run \`npm run docs\`.`);
        assert.ok(line.length <= MOST, `${where} has ${line.length} letters. The most is ${MOST}, so begin the comment with a shorter sentence.`);
      }
    }
  }
  assert.ok(count > 400);
});

/** Where the code says what an option is when nobody gives it. The number stands in the first ( ) of the pattern. */
const DEFAULTS = {
  'run({ maxIterations })': ['engine/handlers/ContinuationResolver.ts', /DEFAULT_MAX_ITERATIONS = ([\d_]+)/],
  'executor.run() maxIterations': ['engine/handlers/ContinuationResolver.ts', /DEFAULT_MAX_ITERATIONS = ([\d_]+)/],
  'executor.run() maxDepth': ['engine/traversal/FlowchartTraverser.ts', /MAX_EXECUTE_DEPTH = ([\d_]+)/],
  'windowed() maxEntries': ['engine/narrative/recorders/WindowedNarrativeFlowRecorder.ts', /constructor\(head = (\d+), tail = 2,/],
  'exponentialBackoff() multiplier': ['attempt/backoff.ts', /\{ baseDelayMs, multiplier = (\d+), maxDelayMs, jitter = 'none', random = drawMathRandom \}/],
  'flushAllDetached() timeoutMs': ['detach/flush.ts', /timeoutMs \?\? ([\d_]+)/],
  'executor.attachCombinedRecorder() flushBudgetMs': ['observer-queue/flushDriver.ts', /flushBudgetMs \?\? (\d+)/],
  'executor.attachCombinedRecorder() maxQueue': ['observer-queue/mergedQueue.ts', /DEFAULT_MAX_QUEUE = ([\d_]+)/],
  'executor.attachCombinedRecorder() sampleEvery': ['observer-queue/ring.ts', /DEFAULT_SAMPLE_EVERY = (\d+)/],
  'narrative() maxValueLength': ['engine/narrative/CombinedNarrativeRecorder.ts', /maxValueLength \?\? (\d+)/],
  'attempts() maxRows': ['recorder/AttemptRecorder.ts', /option\(options\.maxRows, ([\d_]+)/],
  'attempts() exemplars': ['recorder/AttemptRecorder.ts', /option\(options\.exemplars, (\d+)/],
  'attempts() maxPending': ['recorder/AttemptRecorder.ts', /option\(options\.maxPending, (\d+)/],
  'attempts() storeTimeoutMs': ['recorder/AttemptRecorder.ts', /option\(options\.storeTimeoutMs, ([\d_]+)/],
  'workerRecorder() maxPending': ['recorder/worker/recorder.ts', /maxPending = (\d+)/],
  'workerRecorder() maxWaiting': ['recorder/worker/recorder.ts', /maxWaiting = ([\d_]+)/],
  'workerRecorder() timeoutMs': ['recorder/worker/recorder.ts', /timeoutMs = ([\d_]+)/],
  'executor.drainObservers() timeoutMs': ['observer-queue/deferredDispatcher.ts', /timeoutMs \?\? ([\d_]+)/],
  'fileSink() maxBytes': ['sinks/fileSink.ts', /DEFAULT_FILE_SINK_MAX_BYTES = ([\d_ *]+)/],
  'fileSink() maxEntryBytes': ['sinks/fileSink.ts', /DEFAULT_FILE_SINK_MAX_ENTRY_BYTES = ([\d_ *]+)/],
  'fileSink() maxQueuedBytes': ['sinks/fileSink.ts', /DEFAULT_FILE_SINK_MAX_QUEUED_BYTES = ([\d_ *]+)/],
  'fileSink() flushTimeoutMs': ['sinks/fileSink.ts', /DEFAULT_FILE_SINK_FLUSH_TIMEOUT_MS = ([\d_]+)/],
  'readRecordFile() maxBytes': ['sinks/fileSink.ts', /DEFAULT_READ_MAX_BYTES = ([\d_ *]+)/],
  'qualityTrace() maxDepth': ['recorder/qualityTrace.ts', /maxDepth = (\d+)/],
};
test('a number that a card gives for an option that is left out is the number of the code', () => {
  const told = new Map(cards.flatMap(({ cards: all }) => all).flatMap((card) => [[card.name, card.line], ...optionsOf(card).map(({ name, line }) => [`${card.name} ${name}`, line])]).filter(([, line]) => /Without it, that is \d/.test(line)));
  assert.deepEqual([...told.keys()].sort(), Object.keys(DEFAULTS).sort());
  for (const [name, [file, where]] of Object.entries(DEFAULTS)) {
    const [, code] = where.exec(readFileSync(inside(`../../src/lib/${file}`), 'utf8')) ?? assert.fail(`${file} has no ${where}`);
    const [, number, unit] = /Without it, that is ([\d,]+)(?: (seconds|MiB))?\./.exec(told.get(name));
    const inCode = code.replaceAll('_', '').split('*').map(Number).reduce((all, one) => all * one);
    assert.equal(Number(number.replaceAll(',', '')) * ({ seconds: 1000, MiB: 2 ** 20 }[unit] ?? 1), inCode, `${name}: “${told.get(name)}”, and ${file} has ${code}`);
  }
});

test('a page has no card twice, and a card no option twice', () => {
  for (const { slug, cards: all } of cards) {
    assert.equal(new Set(all.map(({ name }) => name)).size, all.length, slug);
    for (const card of all) assert.equal(new Set(optionsOf(card).map(({ name }) => name)).size, optionsOf(card).length, `${slug}: ${card.name}`);
  }
});

test('a card begins with few options, and tells where the others are', () => {
  for (const { slug, cards: all } of cards) {
    for (const { name, first, more } of all) {
      assert.ok(first.length <= 6, `${slug}: ${name} begins with ${first.length} options. Name the most used ones in \`first\`.`);
      assert.deepEqual(more.filter(({ needed }) => needed).map((one) => one.name), [], `${slug}: ${name} hides options that nobody can leave out. Name them in \`first\`.`);
    }
  }
});

test('a call with a long tail of options leads to all of them', () => {
  const card = cards.find(({ slug }) => slug === 'run-a-flow').cards.find(({ name }) => name === 'new FlowChartExecutor()');
  assert.deepEqual([card.more, card.others], [[], '/footPrint/api/footprintjs/interfaces/FlowChartExecutorOptions/']);
  assert.match(readFileSync(inside('by-feature/Card.astro'), 'utf8'), /\{others && <p[^>]*><a href=\{others\}>/);
  assert.match(readFileSync(inside('by-feature/Card.astro'), 'utf8'), /\{needed && <b>needed<\/b>\}/);
  assert.throws(() => cardOf({ call: 'FlowChartExecutor.constructor', rest: 'NoSuchType' }), /leaves its other options to "NoSuchType"/);
});

test('an option that is needed says so, and one that is not does not', () => {
  const needed = (slug, name) => optionsOf(cards.find((one) => one.slug === slug).cards.find((one) => one.name === name)).filter((one) => one.needed).map((one) => one.name);
  assert.deepEqual(needed('try-again', '.retry()'), ['attempts']);
  assert.deepEqual(needed('step-by-step', 'flowChart()'), ['name', 'fn', 'id']);
  // A parameter with a default can be left out.
  assert.deepEqual(needed('recorders', 'topologyRecorder()'), []);
  assert.deepEqual(needed('walk-back-from-any-value', 'qualityTrace()'), ['commitLog', 'qualityRecorder', 'startId']);
  // Nobody but the library calls a recorder.
  assert.deepEqual(needed('try-again', 'recorder.onAttempt'), []);
});

/** What the features leave out, and why. "All names" has every one of them. */
const LEFT_OUT = {
  'they do nothing: a chart does not keep these functions': ['FlowChartBuilder.onStream', 'FlowChartBuilder.onStreamStart', 'FlowChartBuilder.onStreamEnd'],
  'for the parts of the library itself': [
    'FlowChartBuilder._subflowDefs', 'FlowChartBuilder._addToMap', 'FlowChartBuilder._mergeStageMap', 'FlowChartBuilder._prefixNodeTree', 'FlowChartBuilder._stageMapHas', 'FlowChartBuilder.start', 'FlowChartBuilder.startSelector',
    'RunnableFlowChart.buildTimeStructure', 'RunnableFlowChart.root', 'RunnableFlowChart.stageMap', 'RunnableFlowChart.stageDescriptions', 'RunnableFlowChart.subflows', 'RunnableFlowChart.scopeFactory', 'RunnableFlowChart.logger',
    'RunnableFlowChart.enableNarrative', 'RunnableFlowChart.description', 'RunnableFlowChart.inputSchema', 'RunnableFlowChart.outputSchema', 'RunnableFlowChart.outputMapper',
  ],
  'the feature has a shorter way to the same': ['FlowChartBuilder.toMermaid', 'DeciderList.addBranchList', 'SelectorFnList.addBranchList', 'ScopeMethods.$attachScopeRecorder', 'ScopeMethods.$detachScopeRecorder', 'ScopeMethods.$getScopeRecorders'],
  'for a rare need': [
    'FlowChartBuilder.outside', 'FlowChartBuilder.setLogger', 'FlowChartBuilder.setScopeFactory', 'FlowChartBuilder.getStructureBuildErrors', 'ScopeMethods.$toRaw',
    'FlowChartExecutor.detachEmitRecorder', 'FlowChartExecutor.detachFlowRecorder', 'FlowChartExecutor.detachScopeRecorder', 'FlowChartExecutor.getEmitRecorders', 'FlowChartExecutor.getFlowRecorders', 'FlowChartExecutor.getScopeRecorders',
    'FlowChartExecutor.getClosedCapture', 'FlowChartExecutor.getCommitCount', 'FlowChartExecutor.getSubflowManifest', 'FlowChartExecutor.getSubflowSpec', 'FlowChartExecutor.setCommitValues', 'FlowChartExecutor.setReadTracking', 'FlowChartExecutor.setWriteTracking',
  ],
};
test('each thing that a chart, a branch, a scope and an executor can do is on the page of a feature, or left out on purpose', () => {
  const at = (name) => { const { entry, anchor } = find(name); return `${entry.at}#${anchor}`; };
  const shown = new Set(FEATURES.flatMap(({ api }) => api.map(({ call }) => at(call))));
  const leftOut = Object.values(LEFT_OUT).flat();
  const own = ['FlowChartBuilder', 'DeciderList', 'SelectorFnList', 'ScopeMethods', 'FlowChartExecutor', 'RunnableFlowChart'];
  const all = own.flatMap((name) => members(find(name).entry.node).filter((one) => one.name !== 'constructor').map((one) => `${name}.${one.name}`));
  assert.deepEqual(all.filter((name) => !shown.has(at(name))).sort(), leftOut.toSorted(), 'Give a new name to a feature in src/by-feature/list.ts, or say here why it is left out');
});

test('every recorder that the library brings is on a page', () => {
  const { entries } = book.doors.find(({ name }) => name === 'footprintjs/recorders');
  const shown = new Set(FEATURES.flatMap(({ api }) => api.map(({ call }) => find(call).entry.at)));
  // A store for the rows of attempts(), and not a recorder.
  assert.deepEqual(entries.filter(({ folder, at }) => folder === 'functions' && !shown.has(at)).map(({ name }) => name), ['memoryStore']);
});

test('a name with a card leads back to its feature', () => {
  for (const { api, name, slug } of FEATURES) {
    for (const { call, of = [] } of api) {
      // A method is on the page of its class, and a class can belong to many features.
      for (const one of [call, ...of].filter((name) => !find(name).anchor)) assert.ok(uses(find(one).entry).some(({ links }) => links.some(({ href }) => href === hrefOf({ slug }))), `${one} does not name ${name}`);
    }
  }
});

test('a mistake in the list stops the build, and says where it is', () => {
  assert.throws(() => cardOf({ call: 'noSuchName()' }), /has "noSuchName\(\)", and the reference does not know it/);
  assert.throws(() => cardOf({ call: '.retry()', of: ['RetryPolicy'], first: ['tries'] }), /"\.retry\(\)" has no option "tries"\. It has: attempts, /);
  assert.throws(() => cardOf({ call: '.catchError()', of: ['RetryPolicy'] }), /"\.catchError\(\)" takes nothing that is made of "RetryPolicy"/);
  assert.throws(() => cardOf({ call: 'RunOptions.maxIterations', of: ['NoSuchType'] }), /"RunOptions\.maxIterations" takes its options from "NoSuchType", and the reference does not know that/);
});

// --- the pages, the menu and the guides

test('the Features page and the docs have the same features, with the same names', () => {
  assert.deepEqual(FEATURES.filter(({ kind }) => kind).map(({ kind, name, what }) => [kind, name, what]), KINDS.map(({ id, name, what }) => [id, name, what]));
  assert.equal(new Set(FEATURES.map(({ slug }) => slug)).size, FEATURES.length);
  for (const { slug, name } of FEATURES) assert.equal(slug, slugOf(name));
});

test('the menu has every feature once, with its logo', () => {
  const groups = [...new Set(FEATURES.map(({ group }) => group))];
  const items = groups.flatMap((group) => featuresIn(group));
  assert.deepEqual(items.map(({ label, link }) => [label, link]), FEATURES.map(({ name, slug }) => [name, `/features/${slug}/`]));
  assert.deepEqual(items.map(({ attrs }) => attrs.style), FEATURES.map((one) => logo(one)));
  const config = readFileSync(inside('../astro.config.mjs'), 'utf8');
  for (const group of groups) assert.ok(config.includes(`featuresIn('${group}')`), `The menu in astro.config.mjs has no “${group}”`);
});

const docs = globSync('**/*.{md,mdx}', { cwd: inside('content/docs') }).map((file) => file.replace(/(?:^index|\/index)?\.mdx?$/, ''));
test('each guide belongs to a feature, and each place that a feature names is there', () => {
  for (const { name, deeper } of FEATURES) {
    assert.ok(deeper.length, name);
    for (const [title, path] of deeper) {
      if (/^https:/.test(path)) continue;
      const id = path.replace(/\/?(?:#.*)?$/, '');
      assert.ok(docs.includes(id) || existsSync(inside(`pages/${id}.astro`)), `${name}: “${title}” leads to ${path}, and there is none`);
    }
  }
  const guides = docs.filter((id) => /^(?:guides|api)\//.test(id));
  assert.ok(guides.length > 10);
  // The import map tells about all doors, so it is in the menu itself.
  assert.deepEqual(guides.filter((id) => !featureOf(id)), ['api/import-map']);
});

test('on the page of a guide its feature is marked, and it is the way back', () => {
  const link = (feature) => ({ type: 'link', label: feature.name, href: hrefOf(feature), isCurrent: false, attrs: { style: 'color:red' } });
  const route = (id, more = {}) => ({ locals: { starlightRoute: { id, sidebar: [{ type: 'group', label: 'x', entries: FEATURES.map(link) }], pagination: { prev: undefined, next: undefined }, ...more } } });
  const guide = route('guides/features/streaming');
  onRequest(guide, () => {});
  const marks = ({ locals }) => locals.starlightRoute.sidebar[0].entries.filter(({ attrs }) => attrs['aria-current']);
  assert.deepEqual(marks(guide).map(({ label }) => label), ['Stream']);
  assert.match(marks(guide)[0].attrs.style, /^color:red;font-weight/);
  assert.equal(guide.locals.starlightRoute.pagination.prev.label, 'Stream');
  const other = route('blog/first');
  onRequest(other, () => {});
  assert.deepEqual([marks(other), other.locals.starlightRoute.pagination.prev], [[], undefined]);
  // A page that has its own place in the menu keeps it.
  const own = route('guides/features/streaming', { sidebar: [{ type: 'group', label: 'x', entries: FEATURES.map((one, i) => ({ ...link(one), isCurrent: i === 0 })) }] });
  onRequest(own, () => {});
  assert.deepEqual(marks(own), []);
});

// --- the code and what it gave

const samples = globSync('*.ts', { cwd: inside('by-feature/samples') }).map((file) => file.replace('.ts', '')).filter((name) => name !== 'as-code');
const answers = new Map(await Promise.all(samples.map(async (name) => [name, (await from(`by-feature/samples/${name}.ts`)).answer])));
const told = (name) => answers.get(name).lines.join('\n');


test('each feature without a picture has a small program, and no program is left over', () => {
  assert.deepEqual(samples.sort(), FEATURES.filter(({ kind }) => !kind).map(({ slug }) => slug).sort());
  for (const [name, { title, lines }] of answers) assert.ok(title && lines.length > 1 && lines.every((line) => !/undefined|\[object/.test(line)), name);
});

test('the programs show what their pages say', () => {
  assert.deepEqual(JSON.parse(told('inside-a-step')), { items: ['cup', 'book', 'card'], total: 3 });
  assert.match(told('run-a-flow'), /^sharedState {2}\{ total: 149, tier: 'premium' \}/);
  assert.match(told('recorders'), /reads: 1, writes: 2\nmine\n {2}total, tier$/);
  assert.match(told('when-something-fails'), /^thrown +Error: the bank said no\nfailure .*charge#2.*\nsharedState .*amount: 149.*no such address/);
  assert.match(told('know-how-long-it-may-take'), /order +100 ms\ncharge +3,400 ms.*\nsend +500 ms\nin all +4,000 ms {2}fits into the 5,000 ms/);
  assert.match(told('hand-it-to-an-ai-as-a-tool'), /Find what the item costs[\s\S]*required: \['item'\][\s\S]*its answer +\{ price: 149 \}/);
  assert.match(told('get-the-drawing-for-free'), /^flowchart/);
});

test('the story keeps the card number out, and the step still read it', () => {
  assert.doesNotMatch(told('keep-secrets-out-of-the-notes'), /4242/);
  assert.match(told('keep-secrets-out-of-the-notes'), /REDACTED/);
  assert.match(told('keep-secrets-out-of-the-notes'), /paid = "yes"/);
});

test('the code on a page is the code that ran, and a reader can copy all of it', async () => {
  const { region } = await from('model/region.ts');
  for (const name of samples) {
    const source = readFileSync(inside(`by-feature/samples/${name}.ts`), 'utf8');
    const code = region(source, 'code');
    assert.match(code, /^import \{.*\} from 'footprintjs/, name);
    assert.doesNotMatch(code, /\.\.?\//, `${name} shows an import that a reader does not have`);
  }
});

// --- small rules

test('a type is told in a word or two', () => {
  const type = (name, more = {}) => ({ type: 'reference', name, target: -1, ...more });
  const basic = (name) => ({ type: 'intrinsic', name });
  const union = (...types) => ({ type: 'union', types });
  const literal = (value) => ({ type: 'literal', value });
  for (const [one, expected] of [
    [undefined, ''],
    [basic('unknown'), 'any value'],
    [union(basic('undefined'), basic('string')), 'string'],
    [union(literal(false), literal(true), basic('number')), 'number or boolean'],
    [union(literal('inline'), literal('deferred')), "'inline' or 'deferred'"],
    [{ type: 'typeOperator', operator: 'readonly', target: { type: 'array', elementType: basic('string') } }, 'list of string'],
    [type('Readonly', { typeArguments: [type('Partial', { typeArguments: [type('X')] })] }), 'object'],
    [type('ReadonlyArray', { typeArguments: [basic('number')] }), 'list of number'],
    [type('T', { refersToTypeParameter: true }), 'any value'],
    [type('L', { refersToTypeParameter: true }), 'object'],
    [{ type: 'array', elementType: type('L', { refersToTypeParameter: true }) }, 'list of object'],
    [{ type: 'reflection', declaration: { signatures: [{}] } }, 'function'],
    [{ type: 'reflection', declaration: { children: [] } }, 'object'],
    [type('AbortSignal'), 'AbortSignal'],
  ]) assert.equal(words(one, book, [{ name: 'T' }, { name: 'L', type: basic('object') }]), expected);
  for (const { cards: all } of cards) for (const card of all) for (const { name, type: said } of optionsOf(card)) assert.ok(said.length > 0 && said.length < 70, `${card.name} ${name}: ${said}`);
});

test('a letter that stands for a type is told by its limit', () => {
  const [scope] = cards.find(({ slug }) => slug === 'fork').cards.find(({ name }) => name === 'decide()').first;
  assert.deepEqual([scope.name, scope.type], ['scope', 'object']);
});

test('a line of a comment is text, and only its code is code', () => {
  assert.equal(marked('Use `a < b`, and <b>nothing</b> \\*else\\* &lt;i&gt;.'), 'Use <code>a &lt; b</code>, and &lt;b&gt;nothing&lt;/b&gt; *else* &lt;i&gt;.');
  assert.equal(breakable('.addSubFlowChart()'), '.<wbr>add<wbr>Sub<wbr>Flow<wbr>Chart()');
  assert.equal(breakable('a<b'), 'a&lt;b');
});

test('a guide stands in the sky if the page of its feature does, and only then', () => {
  const guide = (path) => ['', '/index'].flatMap((end) => ['.mdx', '.md'].map((kind) => inside(`content/docs/${path.replace(/(#.*)?$/, '').replace(/\/$/, '')}${end}${kind}`))).find(existsSync);
  const real = new Set(FEATURES.filter((one) => one.real).flatMap(({ deeper }) => deeper).filter(([, path]) => path.startsWith('guides/')).map(([, path]) => guide(path)));
  assert.ok(real.size >= 3 && !real.has(undefined));
  const all = globSync(inside('content/docs/**/*.{md,mdx}'));
  assert.ok(all.length > 30);
  for (const file of all) {
    // it comes first, before all words: then the recorder stands beside the title
    const [, , body] = readFileSync(file, 'utf8').split(/^---$/m);
    const [first] = body.replace(/^import .*$/gm, '').trim().split('\n');
    const of = /^<Look of="([\w-]+)" \/>$/.exec(first)?.[1];
    const sky = of ? FEATURES.find(({ slug }) => slug === of)?.real === true : first === '<RealPage />';
    assert.equal(sky, real.has(file), `${file} begins with “${first.slice(0, 60)}”`);
  }
});
