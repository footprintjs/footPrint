/** A comment of the code as Markdown. */
import type { Comment, Foreign, Part } from './typedoc.ts';

const isCode = (text: string) => /^[\w$.()#[\]<>]+$/.test(text);

/** Markdown of the parts of a comment. A comment does not make headings, because the page has its own. */
export function markdown(parts: Part[], linkOf: (target: number | Foreign) => string | undefined): string {
  const text = parts.map((part) => {
    if (part.kind === 'text') return part.text.replace(/<(?=[a-z/!?])/gi, '&lt;').replace(/^#{1,6}[ \t]+(.+?)[ \t#]*$/gm, '**$1**');
    if (part.kind === 'code') return part.text;
    const { target, text: label } = part;
    const to = typeof target === 'string' ? target : target === undefined ? undefined : linkOf(target);
    const name = label.replace(/^import\(.*\)\./, '');
    const shown = isCode(name) ? `\`${name}\`` : name;
    return to ? `[${shown}](${to})` : shown;
  });
  return level(text.join('')).trim();
}

/** The later lines of a comment may stand further to the right. The space that all of them share means nothing. */
function level(text: string) {
  const [first, ...rest] = text.split('\n');
  const space = Math.min(...rest.filter((one) => one.trim()).map((one) => one.search(/\S/)));
  return [first, ...rest.map((one) => one.slice(Number.isFinite(space) ? space : 0))].join('\n');
}

export const summary = (comment: Comment | undefined) => comment?.summary ?? [];

/** The first sentence, on one line, without the name that some comments begin with. It keeps code as code and has no links. */
export function firstSentence(comment: Comment | undefined, name = ''): string {
  const text = markdown(summary(comment), () => undefined).split(/\n\s*\n|\n(?=[-*|`]{1,3}[ \n`])|```/)[0]!.replace(/\s+/g, ' ').trim();
  const hidden: string[] = [];
  const open = text.replace(/`[^`]*`/g, (code) => `\u0000${hidden.push(code) - 1}\u0000`);
  const end = open.search(/(?<!\b(?:e\.g|i\.e|etc|vs|cf))[.!?](?=\s+[\p{Lu}`\u0000(]|$)/u);
  const one = (end < 0 ? open : open.slice(0, end + 1)).replace(/\u0000(\d+)\u0000/g, (_, i) => hidden[i]!);
  const rest = one.replace(new RegExp(`^\`?${name.replace(/[$()]/g, '\\$&')}\`?(?:\\(\\))?\\s+[—–-]\\s+`), '');
  return rest === one ? one : rest.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
}

/** The same without the marks of Markdown, for a search engine. */
export const bare = (text: string) => text.replace(/[`*]/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replaceAll('&lt;', '<');
