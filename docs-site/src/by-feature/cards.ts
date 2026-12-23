/** What the card of a name says: what it does, and under it each of its options. All of it comes from the comments and the types of the code. */
import { opening } from '../reference/core/comment.ts';
import type { Entry } from '../reference/core/book.ts';
import { calls, members, parameterNames, said } from '../reference/core/outline.ts';
import { typeOf } from '../reference/core/type.ts';
import { KIND, type Node, type Type } from '../reference/core/typedoc.ts';
import { reference } from '../reference/site.ts';
import type { Api } from './list.ts';
import { words } from './words.ts';

/** A card tells in so many letters what a name does. The page of the name has the rest. */
export const MOST = 170;

export interface Option {
  readonly name: string;
  readonly type: string;
  readonly needed: boolean;
  readonly line: string;
  readonly href: string;
}
export interface Card {
  readonly name: string;
  readonly line: string;
  readonly href: string;
  /** What to import it from, when it is a thing of its own. */
  readonly door?: string;
  readonly first: readonly Option[];
  readonly more: readonly Option[];
  /** Where the others are, when it has more options than the card tells about. */
  readonly others?: string;
}

const partsOf = (type: Type | undefined): Type[] => (!type ? [] : type.type === 'union' || type.type === 'intersection' ? type.types.flatMap(partsOf) : [type]);
/** The fields of a type that stands right there: `{ path?: string }`. */
const fieldsIn = (type: Type | undefined): Node[] => partsOf(type).flatMap((one) => (one.type === 'reflection' && !one.declaration.signatures ? (one.declaration.children ?? []) : []));
const says = (type: Type | undefined, name: string) => JSON.stringify(type ?? {}).includes(`"name":"${name}"`);

/** The name, with its brackets when it can be called, and with its dot when it hangs on a chart. */
function titleOf(call: string, entry: Entry, member?: Node): string {
  if (!member) return entry.title;
  if (member.kind === KIND.constructor) return `new ${entry.name}()`;
  // A recorder has these. Nobody calls them but the library.
  if (member.kind !== KIND.method || (entry.node.kind === KIND.interface && /^on[A-Z]/.test(member.name))) return member.name;
  const owner = /^(?:scope|executor)\./.exec(call)?.[0] ?? (entry.name === 'RunnableFlowChart' ? 'chart.' : '.');
  return `${owner}${member.name}()`;
}

export function cardOf({ call, as, of = [], first = [], rest }: Api): Card {
  const { book, find, href } = reference();
  const place = find(call);
  if (!place) throw new Error(`The list of features has "${call}", and the reference does not know it.`);
  const { entry, anchor } = place;
  const last = /([$\w]+)(?:\(\))?$/.exec(call)![1]!;
  const member = anchor === undefined ? undefined : members(entry.node).find(({ name }) => name === last);
  const node = member ?? entry.node;
  const here = href(entry.at, anchor);
  const line = (one: Node) => opening(said(one), MOST, one.name);

  const lettersOf = (...nodes: Node[]) => nodes.flatMap(({ typeParameters = [] }) => typeParameters);
  const letters = lettersOf(...calls(node), entry.node);
  const option = (one: Node, to: string, needed: boolean, its = letters): Option =>
    ({ name: one.name, type: one.kind === KIND.method ? 'function' : words(typeOf(one), book, its), needed, line: line(one), href: to });
  const ofType = (name: string, needed: boolean): Option[] => {
    const type = find(name)?.entry;
    if (!type) throw new Error(`"${call}" takes its options from "${name}", and the reference does not know that.`);
    return members(type.node).map((one) => option(one, href(type.at, find(`${name}.${one.name}`)?.anchor), needed && !one.flags?.isOptional, lettersOf(type.node)));
  };
  // Nobody but the library gives a recorder its event.
  const isMoment = entry.node.kind === KIND.interface && /^on[A-Z]/.test(last);
  /** A parameter is one option. When it holds options itself, those are the ones to tell about. */
  const ofParameter = (name: string): Option[] => {
    const all = calls(node).flatMap(({ parameters = [] }) => parameters.filter((one) => one.name === name));
    const needed = !isMoment && !all.some(({ flags, defaultValue }) => flags?.isOptional || defaultValue !== undefined);
    const inside = of.find((type) => all.some((one) => says(one.type, type)));
    if (inside) return ofType(inside, needed);
    const fields = all.flatMap(({ type }) => fieldsIn(type)).map((one) => option(one, here, needed && !one.flags?.isOptional));
    if (fields.length && all.every(({ type }) => type?.type === 'reflection')) return fields;
    const told = all.find((one) => one.comment);
    return [...fields, { name: all[0]!.flags?.isRest ? `...${name}` : name, type: words(all[0]!.type, book, letters), needed, line: told ? opening(told.comment, MOST, name) : '', href: here }];
  };
  const isShape = !member && [KIND.interface, KIND.type].some((kind) => kind === entry.node.kind);
  const taken = calls(node).flatMap(({ parameters = [] }) => parameters);
  const lost = taken.length ? of.find((type) => !taken.some((one) => says(one.type, type))) : undefined;
  if (lost) throw new Error(`"${call}" takes nothing that is made of "${lost}".`);
  const options = calls(node).length ? parameterNames(node).flatMap(ofParameter) : of.length ? of.flatMap((name) => ofType(name, false)) : isShape ? ofType(entry.name, true) : [];

  const known = first.map((name) => options.find((one) => one.name === name) ?? wrong(`"${call}" has no option "${name}". It has: ${options.map((one) => one.name).join(', ')}.`));
  const others = options.filter(({ name }) => !first.includes(name));
  return {
    name: as ?? titleOf(call, entry, member), line: line(node), href: here,
    ...(!member && { door: entry.door }),
    // Without a list of the first ones there are few, and nothing to hide.
    first: first.length ? known : options,
    more: first.length && !rest ? others : [],
    ...(rest && { others: href((find(rest) ?? wrong(`"${call}" leaves its other options to "${rest}", and the reference does not know that.`)).entry.at) }),
  };
}
const wrong = (text: string): never => { throw new Error(text); };
