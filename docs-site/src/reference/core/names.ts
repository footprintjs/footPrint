/** Which name of the library does a piece of code in a text mean? Only a sure answer counts: with two candidates there is none. */
import type { Book, Entry, Place } from './book.ts';
import { members, outline } from './outline.ts';
import { KIND } from './typedoc.ts';

export interface Owners {
  /** The names whose methods a text may write alone, as in `addFunction()`. The first one that has the method is meant. */
  main: string[];
  /** The words that stand for a thing in our examples: `executor.run()` is `FlowChartExecutor.run()`. */
  words: Record<string, string>;
}

export function nameFinder(book: Book, owners: Owners) {
  const byName = new Map<string, Entry[]>();
  for (const entry of book.entries) byName.set(entry.name, [...(byName.get(entry.name) ?? []), entry]);
  const the = (name: string) => { const all = byName.get(name) ?? []; return all.length === 1 ? all[0] : undefined; };
  for (const name of [...owners.main, ...Object.values(owners.words)]) if (!the(name)) throw new Error(`${name} is not one name of ${book.name}.`);
  const member = (entry: Entry, name: string, only?: number): Place | undefined => {
    const found = members(entry.node).find((one) => one.name === name && (only === undefined || one.kind === only));
    return found && { entry, anchor: outline(entry.node).find((heading) => heading.member === found)?.anchor };
  };
  /** `code` as a text writes it: `decide()`, `new FlowChartExecutor(chart)`, `scope.$emit(...)`, `.build()`, `RetryPolicy.attempts`. */
  return (code: string): Place | undefined => {
    const called = /\(.*\)$/s.test(code);
    const name = code.replace(/^new\s+/, '').replace(/\(.*\)$/s, '').replace(/<[^()]*>$/, '').replace(/\?$/, '');
    const path = /^(\.?)([$\w]+)(?:\.([$\w]+))?$/.exec(name);
    if (!path) return undefined;
    const [, dot, first, second] = path as unknown as [string, string, string, string | undefined];
    if (second) { const entry = the(owners.words[first] ?? first); return entry && member(entry, second); }
    if (!dot) { const entry = the(first); if (entry) return { entry }; }
    // A word such as `name` or `run` is an ordinary word, so a method alone needs its dot, its brackets, or a second word in it.
    if (!dot && !called && !/^\$|[a-z][A-Z]/.test(first)) return undefined;
    return owners.main.map((owner) => member(the(owner)!, first, KIND.method)).find(Boolean);
  };
}
export type NameFinder = ReturnType<typeof nameFinder>;
