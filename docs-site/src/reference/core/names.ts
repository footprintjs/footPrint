/** Which name of the library does a piece of code in a text mean? Only a sure answer counts: with two candidates there is none. */
import type { Book, Entry, Place } from './book.ts';
import { calls, members, outline } from './outline.ts';
import { KIND } from './typedoc.ts';

export interface Owners {
  /** The names whose methods a text may write alone, as in `addFunction()`. Only one of them may have the method. */
  main: string[];
  /** The words that stand for a thing in our examples: `executor.run()` is `FlowChartExecutor.run()`. */
  words: Record<string, string>;
}

export function nameFinder(book: Book, owners: Owners) {
  const byName = new Map<string, Entry[]>();
  for (const entry of book.entries) for (const name of new Set([entry.name, ...entry.also.map((one) => one.name)])) byName.set(name, [...(byName.get(name) ?? []), entry]);
  const the = (name: string) => { const all = byName.get(name) ?? []; return all.length === 1 ? all[0] : undefined; };
  for (const name of [...owners.main, ...Object.values(owners.words)]) if (!the(name)) throw new Error(`${name} is not one name of ${book.name}.`);
  const member = (entry: Entry, name: string, only?: number): Place | undefined => {
    const found = members(entry.node).find((one) => one.name === name && (only === undefined || one.kind === only));
    return found && { entry, anchor: outline(entry.node).find((heading) => heading.member === found)?.anchor };
  };
  const isOwn = (entry: Entry, name: string) => [...members(entry.node), ...calls(entry.node).flatMap(({ parameters = [] }) => parameters)].some((one) => one.name === name);
  /**
   * `code` as a text writes it: `decide()`, `new FlowChartExecutor(chart)`, `scope.$emit(...)`, `.build()`, `RetryPolicy.attempts`.
   * `home`: the name whose page the text is on. There a word that is one of its own members or parameters means that one.
   */
  return (code: string, home?: Entry): Place | undefined => {
    const called = /\(.*\)$/s.test(code);
    const name = code.replace(/^new\s+/, '').replace(/\(.*\)$/s, '').replace(/<[^()]*>$/, '').replace(/\?$/, '');
    const path = /^(\.?)([$\w]+)(?:\.([$\w]+))?$/.exec(name);
    if (!path) return undefined;
    const [, dot, first, second] = path as unknown as [string, string, string, string | undefined];
    if (second) { const entry = the(owners.words[first] ?? first); return entry && member(entry, second); }
    // `run` and `attempts` are ordinary words. A name that looks like one needs its dot or its brackets.
    if (!dot && !called && !/[A-Z$_]/.test(first)) return undefined;
    if (home && isOwn(home, first)) return undefined;
    if (!dot) { const entry = the(first); if (entry) return { entry }; }
    const found = owners.main.flatMap((owner) => member(the(owner)!, first, KIND.method) ?? []);
    return found.length === 1 ? found[0] : undefined;
  };
}
export type NameFinder = ReturnType<typeof nameFinder>;
