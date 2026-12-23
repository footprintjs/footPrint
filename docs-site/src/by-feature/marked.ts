/** A line of a comment, or one of our own, as HTML: its code as code, and everything else as the letters that they are. */
const LETTERS: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
/** The reference writes its lines as Markdown, where some letters stand with a sign before them, or as `&lt;`. */
const plain = (text: string) => text.replace(/\\([\\`*_~[\]!<>#|])/g, '$1').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
const safe = (text: string) => text.replace(/[&<>]/g, (one) => LETTERS[one]!);

export const marked = (line: string): string =>
  line.split(/(`[^`]+`)/).map((part) => (/^`.+`$/.test(part) ? `<code>${safe(part.slice(1, -1))}</code>` : safe(plain(part)))).join('');

/** A long name may go on in the next line, before one of its words. */
export const breakable = (name: string): string => name.split(/(?<=[a-z.({])(?=[A-Z$])|(?<=\.)(?=\w)/).map(safe).join('<wbr>');
