/**
 * The pieces of a page as Markdown. `rich`: for a site. A type keeps its links, so it is written as HTML, with the names of
 * classes that start with `ref-`. Not `rich`: for an AI, or for any reader of plain text.
 */
import type { Block, Item, Link } from './page.ts';
import { plain, type Word } from './print.ts';

const safe = (text: string) => text.replace(/[&<>"{}]/g, (letter) => `&#${letter.codePointAt(0)};`);
/** In HTML inside Markdown a line may not be empty, and a mark of Markdown must stay a letter. */
const letters = (text: string) => safe(text).replace(/[*_`[\]\\~|]/g, (letter) => `&#${letter.codePointAt(0)};`).replaceAll('\n', '&#10;');
/** A long type may be broken after a `<`, because a phone has room for about 40 letters. */
const word = ({ text, to, as }: Word) => {
  const inner = as ? `<span class="ref-${as}">${letters(text)}</span>` : letters(text).replaceAll('&#60;', '&#60;<wbr>');
  return to ? `<a href="${safe(to)}">${inner}</a>` : inner;
};
/** Each line of code in an element of its own, with its indent, so that the rest of a long line can stand to the right of its start. */
function lines(words: Word[]) {
  const out: Word[][] = [[]];
  for (const { text, ...more } of words) text.split('\n').forEach((part, i) => { if (i) out.push([]); if (part) out.at(-1)!.push({ text: part, ...more }); });
  return out.map((line) => (line.length ? `<span class="ref-line" style="--in:${/^ */.exec(plain(line))![0].length}">${line.map(word).join('')}</span>` : '<br>')).join('');
}
const inTicks = (text: string) => (text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``);
const link = ({ title, href, note }: Link) => `[${title}](${href})${note ? `: ${note}` : ''}`;
const indent = (text: string) => text.replace(/\n(?!\n)/g, '\n  ');

/** Text for a reader that shows no HTML: a `<` is a `<`. */
export const unescaped = (text: string) => text.replaceAll('&lt;', '<');

export function toMarkdown(blocks: Block[], { rich }: { rich: boolean }): string {
  const type = (all: Word[][]) => all.map((words) => (rich ? `<code class="ref-type">${words.map(word).join('')}</code>` : inTicks(plain(words)))).join(' or ');
  const notes = (all: string[]) => (!all.length ? '' : rich ? all.map((note) => ` <span class="ref-note">${note.replace(/`([^`]*)`/, (_, code) => `<code>${letters(code)}</code>`)}</span>`).join('') : ` (${all.join(', ')})`);
  const item = ({ name, types: words, notes: all, text }: Item) =>
    rich
      ? `- <span class="ref-param"><code class="ref-name">${letters(name)}</code> ${type(words)}${notes(all)}</span>${text ? `\n\n  ${indent(text)}` : ''}`
      : `- ${inTicks(name)}: ${type(words)}${notes(all)}${text ? `. ${indent(text)}` : ''}`;
  const written = blocks.map((block): string => {
    switch (block.is) {
      case 'kind': return rich
        ? `<p class="ref-kind ref-${block.label.toLowerCase()}"><b>${block.label}</b> from <a href="${safe(block.door.href)}"><code>${letters(block.door.title)}</code></a>${block.mark ? ` <span class="ref-mark">${letters(block.mark)}</span>` : ''}</p>`
        : `${block.label} from \`${block.door.title}\`${block.mark ? ` (${block.mark})` : ''}`;
      case 'heading': return `${'#'.repeat(block.level)} ${block.code ? inTicks(block.title) : block.title}`;
      case 'text': return block.text;
      case 'import': return `\`\`\`ts\n${block.text}\n\`\`\``;
      case 'shape': return rich ? `<pre class="ref-shape" tabindex="0" data-pagefind-ignore><code>${lines(block.words)}</code></pre>` : `\`\`\`ts\n${plain(block.words)}\n\`\`\``;
      case 'facts': return rich ? `<p class="ref-facts">${type(block.types)}${notes(block.notes)}</p>` : `${type(block.types)}${notes(block.notes)}`;
      case 'items': return block.items.map(item).join('\n');
      case 'links': return `**${block.title}:**\n\n${block.links.map((one) => `- ${link(one)}`).join('\n')}${block.more ? `\n- and ${block.more} more` : ''}`;
      case 'source': return rich ? `<p class="ref-source">In the code: <a href="${safe(block.link.href)}">${letters(block.link.title)}</a></p>` : `In the code: ${link(block.link)}`;
    }
  });
  const all = `${written.filter(Boolean).join('\n\n')}\n`;
  return rich ? all : unescaped(all);
}
