/** What the page of one name says, piece by piece. How a piece is written: write.ts. */
import type { Book, Entry } from './book.ts';
import { firstSentence, markdown, summary } from './comment.ts';
import { anyName, calls, comments, isInherited, members, outline, parameterNames, said, tagged } from './outline.ts';
import { plain, print, type Doc, type Word } from './print.ts';
import { typeOf, typeWriter } from './type.ts';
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
  /** The pages are for a reader that shows no HTML. */
  plain?: boolean;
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

/** These have a place of their own on the page, or TypeDoc has used them already. */
const PLACED = ['@example', '@returns', '@throws', '@default', '@defaultValue', '@category', '@group', '@module', '@param', '@typeParam'];
const wordOf = (tag: string) => tag.slice(1).replace(/(?<=\p{Ll})(?=\p{Lu})/gu, ' ').toLowerCase().replace(/^./, (letter) => letter.toUpperCase()).replace(/^See$/, 'See also');
const isShort = (value?: string): value is string => value !== undefined && value !== '...' && value.length < 40;

/** One under the other. With an empty line between them when one of them has more than one line. */
const stacked = (all: Word[][]) => {
  const gap = all.some((words) => words.some(({ text }) => text.includes('\n'))) ? '\n\n' : '\n';
  return all.flatMap((words, i) => [...(i ? [{ text: gap }] : []), ...words]);
};
const once = <T>(all: T[]) => all.filter((one, i) => all.findIndex((other) => JSON.stringify(other) === JSON.stringify(one)) === i);

export function pageOf(entry: Entry, site: Site): Block[] {
  const { book } = site;
  const { node } = entry;
  const linkOf = (target: number | Foreign) => {
    if (typeof target !== 'number') return site.foreign(target);
    const place = book.place(target);
    return place && !(place.entry === entry && !place.anchor) ? site.href(place.entry.at, place.anchor) : undefined;
  };
  const write = typeWriter(linkOf, (target) => { const place = book.place(target); return place?.entry.node.id === target ? place.entry.name : undefined; });
  const words = (doc: Doc) => print(doc, WIDTH);
  /** On one line. The page breaks it where it is too long. */
  const typesOf = (all: (Type | undefined)[]) => once(all.map((type) => (type ? print(write.of(type), Infinity) : [{ text: 'unknown' }])));
  const text = (parts: Part[] = []) => markdown(parts, linkOf, site.plain);
  const blocks: Block[] = [];
  const tell = (value: string) => { if (value) blocks.push({ is: 'text', text: value }); };
  const list = (items: Item[]) => { if (items.length) blocks.push({ is: 'items', items }); };
  const tags = (of: Node, tag: string, before = '') => { for (const { content } of tagged(of, tag)) tell(before + text(content)); };
  /** What the comments say. When the ways to call it have different ones, each one has a number. */
  function tellSummary(of: Node) {
    const all = once(comments(of).map((one) => text(summary(one))).filter(Boolean));
    all.forEach((one, i) => tell(all.length > 1 ? `**${i + 1}.** ${one}` : one));
  }
  /** Every other tag, also one that this file does not know: nothing that a comment says gets lost. */
  function tellRest(of: Node) {
    for (const word of once(comments(of).flatMap(({ modifierTags = [] }) => modifierTags))) tell(`**${wordOf(word)}.**`);
    const names = once(comments(of).flatMap(({ blockTags = [] }) => blockTags.map(({ tag }) => tag))).filter((tag) => !PLACED.includes(tag));
    for (const name of names) tags(of, name, name === '@remarks' ? '' : `**${wordOf(name)}:** `);
  }

  const defaults = (of: Node) => [
    ...(isShort(of.defaultValue) ? [`default \`${of.defaultValue}\``] : []),
    ...tagged(of, '@default', '@defaultValue').map(({ content }) => `default ${text(content).replace(/^```\w*\n([^\n]*)\n```$/, '`$1`')}`),
  ];
  /** The fields that have a comment, inside a type that is written out where it is used. */
  function inside(type: Type | undefined, path: string): Item[] {
    if (!type) return [];
    if (type.type !== 'reflection') return once(partsOf(type).flatMap((part) => inside(part, path)));
    const { children = [], signatures = [] } = type.declaration;
    const named = (one: Node) => (path ? `${path}.${one.name}` : one.name);
    return [
      ...children.flatMap((one) => [...told(one, named(one)), ...(one.kind === KIND.method ? calls(one).flatMap(({ parameters = [] }) => parameters.flatMap((given) => [...told(given, `${named(one)}(${given.name})`), ...inside(given.type, given.name)])) : inside(typeOf(one), named(one)))]),
      ...signatures.flatMap(({ parameters = [], type: back }) => [...parameters.flatMap((one) => [...told(one, one.name), ...inside(one.type, one.name)]), ...inside(back, path)]),
    ];
  }
  const told = (one: Node, name: string): Item[] => {
    const says = [...comments(one).map((comment) => text(summary(comment))), ...tagged(one, '@remarks', '@deprecated', '@see').map(({ content }) => text(content))].filter(Boolean).join('\n\n');
    return says ? [{ name, types: typeOf(one) ? typesOf([typeOf(one)]) : [], notes: [...(one.flags?.isReadonly ? ['read only'] : []), ...(one.flags?.isOptional ? ['optional'] : []), ...defaults(one)], text: says }] : [];
  };

  /** Each parameter once. When the ways to call it want another type for it, all of them are shown. */
  const parameters = (of: Node): { item: Item; more: Item[] }[] =>
    parameterNames(of).map((name) => {
      const all = calls(of).flatMap(({ parameters: given = [] }) => given.filter((one) => one.name === name));
      // Another way to call it may have another name in the same place. Only a way that has fewer of them does without it.
      const at = Math.min(...calls(of).map(({ parameters: given = [] }) => given.findIndex((one) => one.name === name)).filter((found) => found >= 0));
      const missing = calls(of).some(({ parameters: given = [] }) => given.length <= at);
      const optional = missing || all.some(({ flags, defaultValue }) => flags?.isOptional || defaultValue !== undefined);
      const shown = name === '__namedParameters' ? 'options' : name;
      return {
        item: {
          name: `${all[0]!.flags?.isRest ? '...' : ''}${shown}`,
          types: typesOf(all.map(({ type }) => type)),
          notes: [...(optional ? ['optional'] : []), ...once(all.flatMap(defaults))],
          text: once(all.map(({ comment }) => text(summary(comment))).filter(Boolean)).join('\n\n'),
        },
        more: once(all.flatMap(({ type }) => inside(type, shown))),
      };
    });
  /** The type parameters that have a comment. */
  const typeParameters = (of: Node): Item[] =>
    once([of, ...calls(of)].flatMap(({ typeParameters: all = [] }) => all).filter(({ comment }) => summary(comment).length).map((one) => ({ name: one.name, types: one.type ? typesOf([one.type]) : [], notes: ['type parameter'], text: text(summary(one.comment)) })));

  function method(of: Node) {
    const name = of.kind === KIND.constructor ? of.signatures![0]!.name.replace(/^new /, '') : of.name;
    blocks.push({ is: 'shape', words: stacked(calls(of).map((one) => words(write.signature(one, { name, flags: of.flags })))) });
    tellSummary(of);
    tellRest(of);
    list([...typeParameters(of), ...parameters(of).flatMap(({ item, more }) => [...(item.text ? [item] : []), ...more])]);
    tags(of, '@returns', '**Returns:** ');
    list(once(calls(of).flatMap(({ type }) => inside(type, ''))));
    tags(of, '@throws', '**Throws:** ');
    tags(of, '@example');
  }
  function property(of: Node) {
    const { isStatic, isAbstract, isProtected, isReadonly, isOptional } = of.flags ?? {};
    const [get, set] = [of.getSignature, of.setSignature];
    const types = typesOf([typeOf(of)]);
    const notes = [
      ...(isStatic ? ['static'] : []), ...(isAbstract ? ['abstract'] : []), ...(isProtected ? ['protected'] : []),
      ...(isReadonly || (get && !set) ? ['read only'] : []), ...(set && !get ? ['write only'] : []), ...(isOptional ? ['optional'] : []),
      // A field is not optional because it has a value from the start. Its type may say the value already.
      ...(isShort(of.defaultValue) && of.defaultValue !== plain(types.flat()) ? [`starts as \`${of.defaultValue}\``] : []), ...defaults({ ...of, defaultValue: undefined }),
    ];
    blocks.push({ is: 'facts', types, notes });
    tellSummary(of);
    tellRest(of);
    list(inside(typeOf(of), of.name));
    tags(of, '@returns', '**Returns:** ');
    tags(of, '@throws', '**Throws:** ');
    tags(of, '@example');
  }

  function definition() {
    const shape = ((): Doc[] => {
      if (node.kind === KIND.function) return calls(node).map((one) => write.signature(one, { name: node.name }));
      if (node.kind === KIND.class) return [write.head(node.flags?.isAbstract ? 'abstract class' : 'class', node)];
      if (node.kind === KIND.interface) return [write.head('interface', node), ...calls(node).map((one) => write.signature(one))];
      if (node.kind === KIND.variable) return [[{ text: 'const', as: 'key' }, ' ', { text: node.name, as: 'name' }, ...(node.type && !members(node).length ? [': ', write.of(node.type)] : [])], ...(members(node).length ? calls(node).map((one) => write.signature(one)) : [])];
      const start: Doc[] = [{ text: 'type', as: 'key' }, ' ', { text: node.name, as: 'name' }, write.parts(node)];
      // The members of a type have a section of their own. What can be called has none.
      if (!members(node).length) return [[...start, ' = ', node.type ? write.of(node.type) : 'unknown']];
      return [start, ...calls(node).map((one) => write.signature(one))];
    })();
    blocks.push({ is: 'shape', words: stacked(shape.map(words)) });
    list(typeParameters(node));
    if (!members(node).length && !calls(node).length) list(inside(node.type, ''));
    const any = anyName(node);
    if (any.length && (members(node).length || node.kind === KIND.interface)) { tell(members(node).length ? 'It may have other properties too:' : 'Its properties:'); blocks.push({ is: 'shape', words: stacked(any.map((one) => words(write.index(one)))) }); }
    for (const one of any) tellSummary(one);
  }

  const place = book.doors.find(({ name }) => name === entry.door)!;
  blocks.push({ is: 'kind', label: entry.label, door: { title: place.name, href: site.href(place.at) }, mark: site.mark(place.name) });
  tellSummary(node);
  const isType = entry.label === 'Type' && node.kind !== KIND.enum;
  blocks.push({ is: 'import', text: `import ${isType ? 'type ' : ''}{ ${node.name} } from '${entry.door}';` });
  for (const { door, name } of entry.also) tell(`Also from [\`${door}\`](${site.href(book.doors.find((one) => one.name === door)!.at)})${name === entry.name ? '' : `, where its name is \`${name}\``}.`);
  tellRest(node);

  for (const heading of outline(node)) {
    blocks.push({ is: 'heading', level: heading.level, title: heading.title, code: heading.level === 3 });
    if (heading.member) { if (heading.member.kind === KIND.method || heading.member.kind === KIND.constructor) method(heading.member); else property(heading.member); continue; }
    if (heading.title === 'Example') tags(node, '@example');
    if (heading.title === 'Definition') definition();
    if (heading.title === 'Parameters') list(parameters(node).flatMap(({ item, more }) => [item, ...more]));
    if (heading.title === 'Returns') {
      blocks.push({ is: 'facts', types: typesOf(calls(node).map(({ type }) => type)), notes: [] });
      tags(node, '@returns');
      list(once(calls(node).flatMap(({ type }) => inside(type, ''))));
    }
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
  const twin = place.entries.find((other) => other !== entry && other.name.toLowerCase() === entry.name.toLowerCase());
  if (twin) tell(`Not the same: the ${twin.label.toLowerCase()} [\`${twin.title}\`](${site.href(twin.at)}).`);
  const [at] = node.sources ?? calls(node)[0]?.sources ?? [];
  if (at) blocks.push({ is: 'source', link: site.source(at.fileName, at.line) });
  return blocks;
}

/** The types that a type is made of. */
function partsOf(type: Type): Type[] {
  switch (type.type) {
    case 'reference': return type.typeArguments ?? [];
    case 'union': case 'intersection': return type.types;
    case 'array': case 'optional': case 'rest': return [type.elementType];
    case 'tuple': return type.elements ?? [];
    case 'namedTupleMember': return [type.element];
    case 'typeOperator': return [type.target];
    case 'indexedAccess': return [type.objectType, type.indexType];
    case 'conditional': return [type.checkType, type.extendsType, type.trueType, type.falseType];
    case 'mapped': return [type.parameterType, type.templateType];
    default: return [];
  }
}

/** One line about a name, for a list. When the code has no comment, at least what a function returns, if that has a name. */
export function lineOf(entry: Entry, plain = false): string {
  const line = firstSentence(said(entry.node), entry.name, plain);
  if (line || entry.label !== 'Function') return line;
  const type = calls(entry.node)[0]?.type;
  return type?.type === 'reference' && !type.refersToTypeParameter ? `Returns \`${type.name}\`.` : '';
}
