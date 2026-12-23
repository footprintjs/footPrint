/** The page of a door, and the page of all doors, as Markdown. */
import type { Again, Book, Door, Entry } from './book.ts';
import { markdown, summary } from './comment.ts';
import { lineOf, type Site } from './page.ts';
import type { Foreign } from './typedoc.ts';

const GROUPS = [['Functions', 'Function'], ['Classes', 'Class'], ['Types', 'Type'], ['Values', 'Value']] as const;
const byName = (a: Again, b: Again) => a.name.localeCompare(b.name, 'en');
/** All that a door hands out, each with the name that it has there. */
export const handsOut = ({ entries, again }: Door): Again[] => [...entries.map((entry) => ({ name: entry.name, title: entry.title, entry })), ...again];

/** The entries of a door with these names. A type may have the name of a value: the value is the one to begin with. */
export const named = (door: Door, names: string[]): Again[] =>
  names.flatMap((name) => handsOut(door).filter((one) => one.name === name).sort((a, b) => Number(a.entry.label === 'Type') - Number(b.entry.label === 'Type')).slice(0, 1));

/** `names`: the ones to show first. */
export function doorPage(door: Door, names: string[], { book, href }: Pick<Site, 'book' | 'href'>): string {
  const all = handsOut(door);
  const linkOf = (target: number | Foreign) => { const place = typeof target === 'number' ? book.place(target) : undefined; return place && href(place.entry.at, place.anchor); };
  const row = ({ name, title, entry }: Again) => {
    const [line, from] = [lineOf(entry), entry.door === door.name ? '' : ` Its home is \`${entry.door}\`${name === entry.name ? '' : `, where its name is \`${entry.name}\``}.`];
    return `- [\`${title}\`](${href(entry.at)})${line || from ? ` ${line}${from}` : ''}`;
  };
  const first = named(door, names);
  const values = first.filter(({ entry }) => entry.label !== 'Type').slice(0, 3).map(({ name }) => name);
  const about = markdown(summary(door.node.comment), linkOf);
  return `${[
    about,
    ...(values.length && !about.includes('```') ? [`\`\`\`ts\nimport { ${values.join(', ')} } from '${door.name}';\n\`\`\``] : []),
    ...(first.length && all.length > 8 ? ['## Start here', `<div class="ref-names ref-start">\n\n${first.map(row).join('\n')}\n\n</div>`] : []),
    ...GROUPS.flatMap(([title, label]) => {
      const group = all.filter(({ entry }) => entry.label === label).sort(byName);
      return group.length ? [`## ${title}`, `<div class="ref-names ref-${label.toLowerCase()}">\n\n${group.map(row).join('\n')}\n\n</div>`] : [];
    }),
  ].filter(Boolean).join('\n\n')}\n`;
}

/** One list of everything, for an AI: what each name is for, and the address of its text. */
export function everything(book: Book, job: (door: Door) => string, address: (at: string) => string): string {
  return `${[
    `# ${book.name}${book.version ? ` ${book.version}` : ''}: every name`,
    'Made from the code. Each link is the page of one name, as plain text.',
    ...book.doors.flatMap((door) => [`## ${door.name}`, job(door), handsOut(door).sort(byName).map(({ name, title, entry }) => `- [${title}](${address(entry.at)}): ${entry.door === door.name ? `${entry.label}. ${lineOf(entry, true)}`.trim() : `The same as ${name === entry.name ? 'in' : `${entry.title} in`} ${entry.door}.`}`).join('\n')]),
  ].filter(Boolean).join('\n\n')}\n`;
}
