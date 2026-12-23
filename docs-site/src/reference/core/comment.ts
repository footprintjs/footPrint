/** A comment of the code as Markdown. */
import type { Comment, Foreign, Part } from './typedoc.ts';

const isCode = (text: string) => /^[\w$.()#[\]<>]+$/.test(text);
/** A link may lead to a page, and to nothing that runs. */
const SAFE = /^(?:https?:\/\/|mailto:|[/#])/i;
/** `mark` as a letter. After an odd number of \ it is one already, and one more \ would make it a mark again. */
const letter = (before: string, mark: string) => (before.length % 2 ? `${before}${mark}` : `${before}\\${mark}`);
/** The words of a comment. TypeDoc gives its code apart from them, so a \` in them is only a letter, and so is a < that would begin HTML. */
const letters = (text: string) =>
  text
    .replace(/<(?=[a-z/!?])/gi, '&lt;')
    .replace(/(\\*)`/g, (_, before: string) => letter(before, '`'))
    // `[a](to)`, and `[a]: to` for a link that has its address somewhere else in the text.
    .replace(/(\\*)\](?=\(\s*<?([^)\s]*)|:\s*<?(\S*))/g, (all, before: string, here?: string, there?: string) => (SAFE.test(here ?? there ?? '') ? all : letter(before, ']')));
/** The words of a link. They have no marks at all. */
const label = (text: string) => text.replace(/[\\`[\]]/g, '\\$&').replaceAll('<', '&lt;');

/** Markdown of the parts of a comment. A comment does not make headings, because the page has its own. `plain`: for a reader that shows no HTML, so nothing in it can do harm. */
export function markdown(parts: Part[], linkOf: (target: number | Foreign) => string | undefined, plain = false): string {
  const words = plain ? (one: string) => one : letters;
  const text = parts.map((part) => {
    if (part.kind === 'text') return words(part.text).replace(/^#{1,6}[ \t]+(.+?)[ \t#]*$/gm, '**$1**');
    if (part.kind === 'code') return part.text;
    const { target } = part;
    const to = typeof target === 'string' ? target : target === undefined ? undefined : linkOf(target);
    const name = part.text.replace(/^import\(.*\)\./, '');
    const shown = isCode(name) ? `\`${name}\`` : plain ? name : label(name);
    return to && SAFE.test(to) && !/[\s()<>]/.test(to) ? `[${shown}](${to})` : shown;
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
export function firstSentence(comment: Comment | undefined, name = '', plain = false): string {
  const text = markdown(summary(comment), () => undefined, plain).split(/\n\s*\n|\n(?=[-*|`]{1,3}[ \n`])|```/)[0]!.replace(/\s+/g, ' ').trim();
  const hidden: string[] = [];
  // A point in a piece of code ends no sentence. A \` begins no code.
  const open = text.replace(/\\.|(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/g, (one) => `\u0000${hidden.push(one) - 1}\u0000`);
  const end = open.search(/(?<!\b(?:e\.g|i\.e|etc|vs|cf))[.!?](?=\s+[\p{Lu}`\u0000(]|$)/u);
  const one = (end < 0 ? open : open.slice(0, end + 1)).replace(/\u0000(\d+)\u0000/g, (_, i) => hidden[i]!);
  const rest = one.replace(new RegExp(`^\`?${name.replace(/[$()]/g, '\\$&')}(?:\\(\\))?\`?(?:\\(\\))?\\s+[—–-]\\s+`), '');
  return rest === one ? one : rest.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
}

/** The same without the marks of Markdown, for a search engine. `text` is plain. */
export const bare = (text: string) => text.replace(/[`*]/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
