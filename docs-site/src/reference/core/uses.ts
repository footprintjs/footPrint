/** Where is a name at work? In examples: what they import. In guides: what they import or name in their text. */
import type { Entry } from './book.ts';
import { exactly } from './exactly.ts';
import type { Link } from './page.ts';
import type { NameFinder } from './names.ts';

export interface Text extends Link { text: string }

const IMPORT = /import\s+(?:type\s+)?(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g;
/** The names that a piece of code imports, as `door name`. */
export function imported(code: string): Set<string> {
  const names = new Set<string>();
  for (const [, list, door] of code.matchAll(IMPORT))
    for (const one of list!.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').split(',')) {
      const name = one.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]!;
      if (name) names.add(`${door} ${name}`);
    }
  return names;
}

/** How often a file of code says a name. For its length, this tells how much the file is about that name. A letter, a digit, `_` or `$` next to it makes another name of it. */
const said = (code: string, name: string) => code.split(new RegExp(`(?<![\\w$.])${exactly(name)}(?![\\w$])`)).length - 1;

/**
 * For each name, the texts that use it. First the ones that are most about it: a guide by how often its text has the name,
 * an example by how much of its code is about it. Of two equal ones, first the one that imports fewer names.
 */
export function usesOf(texts: Text[], entries: Entry[], find?: NameFinder) {
  const found = new Map<Entry, { link: Link; times: number; names: number }[]>();
  for (const { text, ...link } of texts) {
    const names = imported(text);
    const times = new Map<Entry, number>();
    const add = (entry: Entry, much: number) => times.set(entry, (times.get(entry) ?? 0) + much);
    if (names.size) for (const entry of entries) for (const name of new Set([entry, ...entry.also].filter((one) => names.has(`${one.door} ${one.name}`)).map((one) => one.name))) add(entry, find ? 1 : said(text, name) / text.length);
    if (find) for (const [, code] of text.replace(/^([ \t]*)(```+|~~~+)[\s\S]*?^\1\2/gm, '').matchAll(/(?<!`)`([^`\n]+)`(?!`)/g)) { const place = find(code!); if (place) add(place.entry, 1); }
    for (const [entry, much] of times) found.set(entry, [...(found.get(entry) ?? []), { link, times: much, names: names.size }]);
  }
  for (const list of found.values()) list.sort((a, b) => b.times - a.times || a.names - b.names);
  return (entry: Entry, most: number) => { const all = found.get(entry) ?? []; return { links: all.slice(0, most).map(({ link }) => link), more: Math.max(0, all.length - most) }; };
}
