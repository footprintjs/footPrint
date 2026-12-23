/** The headings of a page, in order, with their anchors. An anchor is the one that GitHub, Astro and Fumadocs give the same heading. */
import { KIND, type Node, type Type } from './typedoc.ts';

export type Section = 'Example' | 'Definition' | 'Parameters' | 'Returns' | 'Throws' | 'Constructor' | 'Methods' | 'Properties' | 'Values' | 'Inherited' | 'Used in';
/** A section of the page (level 2), or a member of the name (level 3). */
export type Heading = { anchor: string } & ({ level: 2; title: Section; member?: undefined } | { level: 3; title: string; member: Node });

/** What can be called: the ways to call a function, or a type that is a function. */
export const calls = (node: Node): Node[] => node.signatures ?? (node.type?.type === 'reflection' ? (node.type.declaration.signatures ?? []) : []);
export const members = (node: Node): Node[] => node.children ?? (node.type?.type === 'reflection' ? (node.type.declaration.children ?? []) : []);
/** The comment of a name. TypeDoc keeps the one of a function at the first way to call it that has one. */
export const said = (node: Node) =>
  [node, ...calls(node), ...(node.getSignature ? [node.getSignature] : [])].map(({ comment }) => comment).find((comment) => comment?.summary?.length || comment?.blockTags?.some(({ tag }) => tag !== '@category'));
export const tagged = (node: Node, tag: string) => said(node)?.blockTags?.filter((one) => one.tag === tag) ?? [];
/** A member that another documented name has already. Its page tells about it. TypeDoc writes -1 for a name that no door hands out. */
export const isInherited = (member: Node) => member.inheritedFrom?.type === 'reference' && typeof member.inheritedFrom.target === 'number' && member.inheritedFrom.target >= 0;

const own = (node: Node, ...kinds: number[]) => members(node).filter((member) => kinds.includes(member.kind) && !isInherited(member));
export const parameterNames = (node: Node) => [...new Set(calls(node).flatMap(({ parameters = [] }) => parameters.map(({ name }) => name)))];
const isNothing = (type?: Type) => !type || (type.type === 'intrinsic' && type.name === 'void');
const titleOf = (member: Node) => (member.kind === KIND.constructor ? `new ${member.signatures?.[0]?.name.replace(/^new /, '') ?? ''}()` : calls(member).length && member.kind === KIND.method ? `${member.name}()` : member.name);

/** `Foo()` gives `foo`. The second one of a page gives `foo-1`. */
function anchors() {
  const seen = new Map<string, number>();
  return (title: string) => {
    const slug = title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replaceAll(' ', '-');
    let [name, times] = [slug, seen.get(slug) ?? 0];
    while (seen.has(name)) name = `${slug}-${++times}`;
    seen.set(slug, times).set(name, seen.get(name) ?? 0);
    return name;
  };
}

export function outline(node: Node): Heading[] {
  const anchor = anchors();
  const out: Heading[] = [];
  const section = (title: Section, is: boolean, inside: Node[] = []) => {
    if (!is && !inside.length) return;
    out.push({ level: 2, title, anchor: anchor(title) });
    for (const member of inside) { const name = titleOf(member); out.push({ level: 3, title: name, member, anchor: anchor(name) }); }
  };
  const isShape = !!members(node).length || node.kind === KIND.class || node.kind === KIND.interface;
  section('Example', !!tagged(node, '@example').length);
  section('Definition', node.kind !== KIND.enum && (!isShape || !!calls(node).length || !!node.typeParameters?.length || !!node.extendedTypes?.length || !!node.indexSignatures?.length));
  section('Parameters', !!parameterNames(node).length);
  section('Returns', calls(node).some(({ type }) => !isNothing(type)));
  section('Throws', !!tagged(node, '@throws').length);
  section('Constructor', false, own(node, KIND.constructor));
  section('Methods', false, own(node, KIND.method));
  section('Properties', false, own(node, KIND.property, KIND.accessor, KIND.variable));
  section('Values', false, own(node, KIND.enumMember));
  section('Inherited', members(node).some(isInherited));
  return out;
}
