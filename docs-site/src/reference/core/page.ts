/** What the page of one name says, piece by piece. How a piece is written: write.ts. */
import type { Book, Entry } from './book.ts';
import { markdown, firstSentence, summary } from './comment.ts';
import { calls, isInherited, members, outline, parameterNames, said, tagged } from './outline.ts';
import { print, type Doc, type Word } from './print.ts';
import { typeWriter } from './type.ts';
import { KIND, type Foreign, type Node, type Part, type Type } from './typedoc.ts';

export interface Link { title: string; href: string; note?: string }
/** What a page needs to know about the site that shows it. */
export interface Site {
  book: Book;
  /** The address of a page, given its own address in the book. */
  href(at: string, anchor?: string): string;
  /** The address of a name of another library. */
  foreign(name: Foreign): string | undefined;
  /** The address of a line of the code. */
  source(file: string, line: number): Link;
  /** What shows this name at work: guides, examples. A list for each kind of thing. */
  uses(entry: Entry): { kind: string; links: Link[]; more: number }[];
  /** A word about a door that every page of it shows, such as "Engine internals". */
  mark(door: string): string | undefined;
}

/** `types`: more than one when the ways to call a function want different ones. */
export interface Item { name: string; types: Word[][]; notes: string[]; text: string }
export type Block =
  | { is: 'kind'; label: string; door: Link; mark?: string }
  | { is: 'heading'; level: 2 | 3; title: string; code: boolean }
  | { is: 'text'; text: string }
  | { is: 'import'; text: string }
  | { is: 'shape'; words: Word[] }
  | { is: 'facts'; types: Word[][]; notes: string[] }
  | { is: 'items'; items: Item[] }
  | { is: 'links'; title: string; links: Link[]; more: number }
  | { is: 'source'; link: Link };

/** Letters in a line of code. A phone shows about 40, and breaks the longer ones. */
const WIDTH = 62;

const notesOf = ({ flags = {}, defaultValue }: Node) => [
  ...(flags.isStatic ? ['static'] : []),
  ...(flags.isReadonly ? ['read only'] : []),
  ...(flags.isOptional || defaultValue !== undefined ? ['optional'] : []),
  ...(defaultValue !== undefined && defaultValue !== '...' && defaultValue.length < 40 ? [`default \`${defaultValue}\``] : []),
];
/** One under the other. With an empty line between them when one of them has more than one line. */
const stacked = (all: Word[][]) => {
  const gap = all.some((words) => words.some(({ text }) => text.includes('\n'))) ? '\n\n' : '\n';
  return all.flatMap((words, i) => [...(i ? [{ text: gap }] : []), ...words]);
};
const same = (a: Word[], b: Word[]) => JSON.stringify(a) === JSON.stringify(b);

export function pageOf(entry: Entry, site: Site): Block[] {
  const { book } = site;
  const { node } = entry;
  const linkOf = (target: number | Foreign) => {
    if (typeof target !== 'number') return site.foreign(target);
    const place = book.place(target);
    return place && !(place.entry === entry && !place.anchor) ? site.href(place.entry.at, place.anchor) : undefined;
  };
  const write = typeWriter(linkOf);
  const words = (doc: Doc) => print(doc, WIDTH);
  /** On one line. The page breaks it where it is too long. */
  const typeWords = (type?: Type) => (type ? print(write.of(type), Infinity) : [{ text: 'unknown' }]);
  const typesOf = (all: (Type | undefined)[]) => all.map(typeWords).filter((one, i, list) => list.findIndex((other) => same(one, other)) === i);
  const text = (parts: Part[]) => markdown(parts, linkOf);
  const blocks: Block[] = [];
  const tell = (value: string) => { if (value) blocks.push({ is: 'text', text: value }); };
  const tags = (of: Node, tag: string) => { for (const { content } of tagged(of, tag)) tell(text(content)); };

  /** Each parameter once. When the ways to call it want another type for it, all of them are shown. */
  const parameters = (of: Node): Item[] =>
    parameterNames(of).map((name) => {
      const all = calls(of).flatMap(({ parameters: given = [] }) => given.filter((one) => one.name === name));
      const [first] = all as [Node];
      const missing = calls(of).some(({ parameters: given = [] }) => !given.some((one) => one.name === name));
      const optional = all.some(({ flags, defaultValue }) => flags?.isOptional || defaultValue !== undefined) || missing;
      return {
        name: `${first.flags?.isRest ? '...' : ''}${name === '__namedParameters' ? 'options' : name}`,
        types: typesOf(all.map(({ type }) => type)),
        notes: [...(optional ? ['optional'] : []), ...notesOf({ ...first, flags: {} }).filter((note) => note.startsWith('default'))],
        text: text(summary(all.find(({ comment }) => comment?.summary?.length)?.comment)),
      };
    });

  const returns = (of: Node) => { blocks.push({ is: 'facts', types: typesOf(calls(of).map(({ type }) => type)), notes: [] }); tags(of, '@returns'); };

  function method(of: Node) {
    const name = of.kind === KIND.constructor ? of.signatures![0]!.name : of.name;
    blocks.push({ is: 'shape', words: stacked(calls(of).map((one) => words(write.signature({ ...one, name }, { name })))) });
    tell(text(summary(said(of))));
    const items = parameters(of);
    if (items.some((item) => item.text)) blocks.push({ is: 'items', items: items.filter((item) => item.text) });
    for (const [tag, word] of [['@returns', 'Returns'], ['@throws', 'Throws']] as const) for (const { content } of tagged(of, tag)) tell(`**${word}:** ${text(content)}`);
    tags(of, '@example');
  }
  function property(of: Node) {
    const get = of.getSignature ?? of;
    blocks.push({ is: 'facts', types: [typeWords(get.type)], notes: notesOf(of) });
    tell(text(summary(said(of) ?? get.comment)));
    tags(of, '@example');
  }

  function definition() {
    const ways = calls(node);
    const start: Doc = [{ text: 'type', as: 'key' }, ' ', { text: node.name, as: 'name' }, write.parts(node), ' = '];
    if (node.signatures) return ways.map((one) => write.signature(one, { name: node.name }));
    if (node.kind === KIND.class) return [write.head('class', node)];
    if (node.kind === KIND.interface) return [write.head('interface', node), ...(node.indexSignatures ?? []).map(() => write.of({ type: 'reflection', declaration: { ...node, children: [], signatures: [] } }))];
    if (node.kind === KIND.variable) return [[{ text: 'const', as: 'key' as const }, ' ', { text: node.name, as: 'name' as const }, ...(node.type && !members(node).length ? [': ', write.of(node.type)] : [])]];
    return [members(node).length ? start.slice(0, 4) : [start, node.type ? write.of(node.type) : 'unknown']];
  }

  const place = book.doors.find(({ name }) => name === entry.door)!;
  blocks.push({ is: 'kind', label: entry.label, door: { title: place.name, href: site.href(place.at) }, mark: site.mark(place.name) });
  tell(text(summary(said(node))));
  const isType = entry.label === 'Type' && node.kind !== KIND.enum;
  blocks.push({ is: 'import', text: `import ${isType ? 'type ' : ''}{ ${node.name} } from '${entry.door}';` });
  tags(node, '@remarks');

  for (const heading of outline(node)) {
    blocks.push({ is: 'heading', level: heading.level, title: heading.title, code: heading.level === 3 });
    if (heading.member) { if (heading.member.kind === KIND.method || heading.member.kind === KIND.constructor) method(heading.member); else property(heading.member); continue; }
    if (heading.title === 'Example') tags(node, '@example');
    if (heading.title === 'Definition') blocks.push({ is: 'shape', words: stacked(definition().map(words)) });
    if (heading.title === 'Parameters') blocks.push({ is: 'items', items: parameters(node) });
    if (heading.title === 'Returns') returns(node);
    if (heading.title === 'Throws') tags(node, '@throws');
    if (heading.title === 'Inherited') inherited();
  }

  /** The members that it has from another name, one list for each. */
  function inherited() {
    const from = new Map<string, { at: string; names: string[] }>();
    for (const member of members(node).filter(isInherited)) {
      const target = book.place((member.inheritedFrom as { target: number }).target)!;
      const known = from.get(target.entry.name) ?? { at: target.entry.at, names: [] };
      known.names.push(`[\`${member.name}\`](${site.href(target.entry.at, target.anchor)})`);
      from.set(target.entry.name, known);
    }
    for (const [name, { at, names }] of from) tell(`From [\`${name}\`](${site.href(at)}): ${names.join(', ')}.`);
  }

  const uses = site.uses(entry).filter(({ links }) => links.length);
  if (uses.length) blocks.push({ is: 'heading', level: 2, title: 'Used in', code: false });
  for (const { kind, links, more } of uses) blocks.push({ is: 'links', title: kind, links, more });
  for (const { content } of tagged(node, '@see')) tell(`**See also:** ${text(content)}`);
  const twin = place.entries.find((other) => other !== entry && other.name.toLowerCase() === entry.name.toLowerCase());
  if (twin) tell(`Not the same: the ${twin.label.toLowerCase()} [\`${twin.title}\`](${site.href(twin.at)}).`);
  const [at] = node.sources ?? calls(node)[0]?.sources ?? [];
  if (at) blocks.push({ is: 'source', link: site.source(at.fileName, at.line) });
  return blocks;
}

/** One line about a name, for a list. When the code has no comment, at least what a function returns, if that has a name. */
export function lineOf(entry: Entry): string {
  const line = firstSentence(said(entry.node), entry.name);
  if (line || entry.label !== 'Function') return line;
  const [type] = calls(entry.node).map((one) => one.type);
  return type?.type === 'reference' && !type.refersToTypeParameter ? `Returns \`${type.name}\`.` : '';
}
