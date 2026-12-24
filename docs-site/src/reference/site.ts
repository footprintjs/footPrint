/** The reference of footprintjs: what `core/` needs to know about this library and this site. */
import { existsSync, globSync, readFileSync } from 'node:fs';
import { FOOTTRACE_DOCS, IMPORT_MAP, INTERNALS_DOOR, isEngineDoor } from '../../../scripts/api-doors/site.mjs';
import { FEATURES, hrefOf } from '../by-feature/list.ts';
import { REPOSITORY, SITE } from '../site.ts';
import { readBook, type Again, type Door, type Entry } from './core/book.ts';
import { named } from './core/door.ts';
import { nameFinder } from './core/names.ts';
import type { Site } from './core/page.ts';
import type { Foreign } from './core/typedoc.ts';
import { usesOf, type Text } from './core/uses.ts';

export const API = '/footPrint/api/';
/** An address for a reader who is not on the site. */
export const whole = (href: string) => new URL(href, SITE).href;
/** From where the build starts: `docs-site`. */
const ROOT = '../';
const DOCS = 'src/content/docs/';
const DATA = `${ROOT}api-docs.json`;
const read = (file: string) => readFileSync(file, 'utf8');

/** The names that the import map shows for each door, and what the door is for. */
export interface Row { door: string; job: string; names: string[] }
export const rows: Row[] = JSON.parse(read(ROOT + IMPORT_MAP));

/** `examples/runtime-features/break/03-decider.ts` is "Break: decider". Many folders have a file with the same name. */
const titleOf = (path: string) => path.replace(/\.\w+$/, '').split('/').slice(-2).map((part) => part.replace(/^\d+[a-z]?-/, '').replaceAll('-', ' ')).join(': ').replace(/^./, (letter) => letter.toUpperCase());

const guides = (): Text[] =>
  globSync(`${DOCS}{getting-started,guides,api}/**/*.mdx`).sort().map((file) => {
    const text = read(file);
    return { title: /^title:\s*['"]?(.+?)['"]?\s*$/m.exec(text)![1]!, href: `/footPrint/${file.slice(DOCS.length).replace(/\.mdx$/, '/')}`, text };
  });
const examples = (): Text[] =>
  globSync(`${ROOT}examples/**/*.ts`).sort().filter((file) => !/\/_|\.(?:d|test|types)\.ts$/.test(file)).map((file) => {
    const path = file.slice(ROOT.length);
    return { title: titleOf(path), href: `${REPOSITORY}/blob/main/${path}`, text: read(file) };
  });

/** A name of the record library has no page of its own yet. Its place in the code, at the version that this library uses, tells about it. */
const foottrace = () => {
  const { version } = JSON.parse(read(`${ROOT}node_modules/foottrace/package.json`)) as { version: string };
  return ({ packagePath }: Foreign) => `https://github.com/footprintjs/foottrace/blob/v${version}/${packagePath.replace(/^dist\/(?:types|esm)\//, 'src/').replace(/\.d\.ts$/, '.ts')}`;
};

function load() {
  if (!existsSync(DATA)) throw new Error('The reference is made from api-docs.json, and there is none. Run `npm run docs` in the root of the repository first.');
  const book = readBook(JSON.parse(read(DATA)));
  const href = (at: string, anchor?: string) => `${API}${at}/${anchor ? `#${anchor}` : ''}`;
  const find = nameFinder(book, {
    main: ['FlowChartExecutor', 'FlowChartBuilder', 'RunnableFlowChart', 'RunContext', 'ScopeMethods'],
    words: { executor: 'FlowChartExecutor', scope: 'ScopeMethods', chart: 'RunnableFlowChart', builder: 'FlowChartBuilder' },
  });
  const [inGuides, inExamples] = [usesOf(guides(), book.entries, find), usesOf(examples(), book.entries)];
  const toFoottrace = foottrace();
  /** The features whose page tells about this name. */
  const inFeatures = (entry: Entry) => FEATURES.filter(({ api }) => api.some(({ call, of = [] }) => [call, ...of].some((name) => { const place = find(name); return place?.entry === entry && !place.anchor; })));
  const site: Site = {
    book, href,
    foreign: (name) => (name.packageName === 'foottrace' ? toFoottrace(name) : undefined),
    source: (file, line) => ({ title: `src/${file}, line ${line}`, href: `${REPOSITORY}/blob/main/src/${file}#L${line}` }),
    uses: (entry) => [
      { kind: 'Features', links: inFeatures(entry).map((one) => ({ title: one.name, href: hrefOf(one) })), more: 0 },
      { kind: 'Guides', ...inGuides(entry, 4) },
      { kind: 'Examples that run', ...inExamples(entry, 4) },
    ],
    mark: (door) => (door === INTERNALS_DOOR ? 'Engine internals' : undefined),
  };
  return { ...site, find };
}
/** The same for the plain text: each link has its whole address, and a name leads to the plain text of its page. */
export const forText = (site: Site): Site => ({
  ...site,
  plain: true,
  href: (at) => whole(`${API}${at}.md`),
  uses: (entry) => site.uses(entry).map((use) => ({ ...use, links: use.links.map((link) => ({ ...link, href: whole(link.href) })) })),
});
let made: ReturnType<typeof load> | undefined;
/** Read once for a build. */
export const reference = () => (made ??= load());

/** The names of a row of the import map, each with its page. A name of the record library has none here. */
export function entriesOf({ door, names }: Row): Again[] {
  const found = reference().book.doors.find(({ name }) => name === door);
  return found ? named(found, names) : [];
}
export function namesOf(row: Row) {
  const entries = entriesOf(row);
  return row.names.map((name) => { const entry = entries.find((one) => one.name === name); return { name, href: entry && reference().href(entry.entry.at) }; });
}
export const jobOf = (door: Door | string) => rows.find((row) => row.door === (typeof door === 'string' ? door : door.name))?.job ?? '';
export { FOOTTRACE_DOCS, INTERNALS_DOOR, isEngineDoor };
