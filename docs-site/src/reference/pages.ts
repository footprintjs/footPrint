/** The pages of the reference, as pages of the docs. So the menu, the search, both themes and the phone are the ones of every other page. */
import type { Loader } from 'astro/loaders';
import { pathToFileURL } from 'node:url';
import { bare, firstSentence } from './core/comment.ts';
import { doorPage } from './core/door.ts';
import { lineOf, pageOf } from './core/page.ts';
import { toMarkdown } from './core/write.ts';
import { stranger } from './guard.ts';
import { API, entriesOf, FOOTTRACE_DOCS, forText, isEngineDoor, jobOf, reference, rows } from './site.ts';

export interface Page { id: string; title: string; description: string; body: string; text?: string }

function overview(): string {
  const { book, href } = reference();
  const card = (door: string, to: string, count: string, names: string) => `<li><a class="ref-door" href="${to}"><b>${door}</b></a> <span class="ref-note">${count}</span><p>${jobOf(door)}</p>${names}</li>`;
  const cards = rows.filter(({ door }) => isEngineDoor(door)).map((row) => {
    const { name: door, entries, again, at } = book.doors.find(({ name }) => name === row.door)!;
    return card(door, href(at), `${entries.length + again.length} names`, `<p class="ref-first">${entriesOf(row).slice(0, 4).map(({ title, entry }) => `<a href="${href(entry.at)}"><code>${title}</code></a>`).join(' ')}</p>`);
  });
  return `Every name that you can import, on a page of its own. The pages are made from the code, so they always say what the code says.

Looking for one name? Type it in the search at the top. New here? Begin with the [Quick Start](/footPrint/getting-started/quick-start/).

<ul class="ref-doors">${cards.join('')}<li><a class="ref-door" href="${FOOTTRACE_DOCS}"><b>foottrace</b></a><p>${jobOf('foottrace')} A library of its own.</p></li></ul>

For an AI: [every name as plain text](${API}llms.txt).
`;
}

const asText = (at: string) => `\n<p class="ref-text"><a href="${API}${at}.md">This page as plain text, for an AI</a></p>\n`;

/** `text`: the page of a name or of a door as plain text. */
export function pages(): Page[] {
  const site = reference();
  const { book } = site;
  const plain = forText(site);
  return [
    { id: 'api', title: 'API reference', description: 'Every name that you can import from footprintjs, made from the code.', body: overview() },
    ...book.doors.map((door): Page => {
      const first = rows.find((row) => row.door === door.name)?.names ?? [];
      return {
        id: `api/${door.at}`, title: door.name, description: bare(jobOf(door) || firstSentence(door.node.comment, '', true)),
        body: doorPage(door, first, site) + asText(door.at),
        text: `# ${door.name}\n\n${doorPage(door, first, plain)}`,
      };
    }),
    ...book.entries.map((entry): Page => {
      return {
        id: `api/${entry.at}`, title: entry.title,
        description: bare(lineOf(entry, true)) || `${entry.label} from ${entry.door}.`,
        body: toMarkdown(pageOf(entry, site), { rich: true }) + asText(entry.at),
        text: `# ${entry.title}\n\n${toMarkdown(pageOf(entry, plain), { rich: false })}`,
      };
    }),
  ];
}
/** The loader of the docs, and after it the pages of the reference. */
export function withReference(docs: Loader): Loader {
  return {
    ...docs,
    name: 'docs-with-reference',
    async load(context) {
      await docs.load(context);
      const { store, parseData, renderMarkdown, generateDigest } = context;
      for (const { id, title, description, body } of pages()) {
        const filePath = `src/content/docs/${id === 'api' ? 'api/index' : id}.md`;
        const head = [{ tag: 'link' as const, attrs: { rel: 'stylesheet', href: '/footPrint/reference.css' } }];
        const data = await parseData({ id, data: { title, description, editUrl: false, head, pagefind: true } });
        const rendered = await renderMarkdown(body, { fileURL: pathToFileURL(filePath) });
        const strange = stranger(rendered.html);
        if (strange) throw new Error(`The page ${id} has ${strange}, which no page of the reference may have. Look for it in the comments of the code.`);
        store.set({ id, data, body, filePath, digest: generateDigest(body + title), rendered });
      }
    },
  };
}
