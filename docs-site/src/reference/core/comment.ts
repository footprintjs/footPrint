/** A comment of the code as Markdown. */
import { exactly } from './exactly.ts';
import type { Comment, Foreign, Part } from './typedoc.ts';

const isCode = (text: string) => /^[\w$.()#[\]<>]+$/.test(text);
/** A link may lead to a page, and to nothing that runs. */
export const isSafe = (to: string) => /^(?:https?:\/\/|mailto:|[/#])/i.test(to);
/** After an odd number of \ a mark is a letter already, and one more \ would make it a mark again. */
const isLetter = (before: string) => before.length % 2 === 1;
/**
 * The words of a comment. TypeDoc gives its code and its {@link}s apart from them, so a \` or a < in them is only a letter.
 * What comes after the words is not known here: a ] or a \ at their end may not become a mark by it.
 */
const letters = (text: string) =>
  text
    // `<https://a.dev>` is a link. No other < begins one, and none begins HTML.
    .replace(/(\\*)<(?!(?:https?:\/\/|mailto:)[^\s<>]*>)/g, (_, before: string) => `${isLetter(before) ? before.slice(1) : before}&lt;`)
    .replace(/(\\*)`/g, (all, before: string) => (isLetter(before) ? all : `${before}\\\``))
    // `[a](to)`, and `[a]: to` for a link that has its address somewhere else in the text.
    .replace(/(\\*)\](?=\(\s*<?([^)\s]*)|:\s*<?(\S*)|$)/g, (all, before: string, here?: string, there?: string) => (isLetter(before) || isSafe(here ?? there ?? '') ? all : `${before}\\]`))
    // An image, a footnote, a box to tick and a note in a frame (`:::note`) are no part of a comment here. They stay as they are written.
    .replace(/(\\*)(!(?=\[)|\[(?=\^|[ x]\]\s)|:(?=::))/gi, (all, before: string, mark: string) => (isLetter(before) ? all : `${before}\\${mark}`))
    .replace(/\\+$/, (end) => (isLetter(end) ? `${end}\\` : end));
/** The words of a link. They have no marks at all. */
const label = (text: string) => text.replace(/[\\`[\]]/g, '\\$&').replaceAll('<', '&lt;');
/** A piece of code in a line stays in that line, because a new line can begin a list in the middle of it. A block of code has lines. */
const inLine = (code: string) => (/^(?:```|~~~).*\n/.test(code) ? code : code.replace(/\s*\n\s*/g, ' '));

/** Markdown of the parts of a comment. A comment does not make headings, because the page has its own. `plain`: for a reader that shows no HTML, so nothing in it can do harm. */
export function markdown(parts: Part[], linkOf: (target: number | Foreign) => string | undefined, plain = false): string {
  const words = plain ? (one: string) => one : letters;
  const text = parts.map((part) => {
    if (part.kind === 'text') return words(part.text).replace(/^#{1,6}[ \t]+(.+?)[ \t#]*$/gm, '**$1**');
    if (part.kind === 'code') return inLine(part.text);
    // Nobody here knows where a path in the code leads, so it is no link. The words show it as it is written.
    if (part.kind === 'relative-link') return plain ? part.text : label(part.text);
    if (part.kind !== 'inline-tag') throw new Error(`A comment has "${(part as Part).text}", a ${(part as Part).kind}, and the reference cannot show it.`);
    const { target } = part;
    const to = typeof target === 'string' ? target : target === undefined ? undefined : linkOf(target);
    const name = part.text.replace(/^import\(.*\)\./, '');
    const shown = isCode(name) ? `\`${name}\`` : plain ? name : label(name);
    return to && isSafe(to) && !/[\s()<>]/.test(to) ? `[${shown}](${to})` : shown;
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

/** An end of a sentence. A point in a piece of code is none, because the code is hidden when this looks. */
const END = /(?<!\b(?:e\.g|i\.e|etc|vs|cf))[.!?](?=\s+[\p{Lu}`\u0000(]|$)/gu;

/**
 * The sentences that a comment begins with, on one line, without the name that some comments begin with: the first one, and
 * after it those of the same paragraph while all of them together have no more than `most` letters. They keep code as code and have no links.
 */
export function opening(comment: Comment | undefined, most: number, name = '', plain = false): string {
  const text = markdown(summary(comment), () => undefined, plain).split(/\n\s*\n|\n(?=[-*|`]{1,3}[ \n`])|```/)[0]!.replace(/\s+/g, ' ').trim();
  const hidden: string[] = [];
  // A \` begins no code.
  const open = text.replace(/\\.|(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/g, (one) => `\u0000${hidden.push(one) - 1}\u0000`);
  const shown = (one: string) => one.replace(/\u0000(\d+)\u0000/g, (_, i) => hidden[i]!);
  const [first = text, ...longer] = [...open.matchAll(END)].map(({ index }) => shown(open.slice(0, index + 1)));
  const one = longer.filter(({ length }) => length <= most).at(-1) ?? first;
  const rest = one.replace(new RegExp(`^\`?${exactly(name)}(?:\\(\\))?\`?(?:\\(\\))?\\s+[—–-]\\s+`), '');
  return rest === one ? one : rest.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
}
export const firstSentence = (comment: Comment | undefined, name = '', plain = false) => opening(comment, 0, name, plain);

/** The same without the marks of Markdown, for a search engine. `text` is plain. */
export const bare = (text: string) => text.replace(/[`*]/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
