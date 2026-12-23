/**
 * A pretty printer: text that knows where it may be broken, set to a width. Wadler, "A prettier printer" (1998).
 * A group stays on one line when it fits, else all its own breaks become new lines.
 */
export interface Word { text: string; to?: string; as?: 'name' | 'part' | 'string' | 'key' }
/** On one line it is `flat`. Broken, it is `before`, a new line, and `after`. */
interface Break { flat: string; before?: string; after?: string }
export type Doc = string | Word | Doc[] | { nest: Doc } | { group: Doc } | { line: Break };

export const line = (flat = '', more: Omit<Break, 'flat'> = {}): Doc => ({ line: { flat, ...more } });
export const group = (doc: Doc): Doc => ({ group: doc });
export const nest = (doc: Doc): Doc => ({ nest: doc });
/** `docs` with `between` them. */
export const join = (docs: Doc[], between: Doc): Doc[] => docs.flatMap((doc, i) => (i ? [between, doc] : [doc]));
/** `open` and `close` around a list that has a line of its own for each part when it is too long. */
export const list = (open: string, docs: Doc[], close: string, { flat = '', between = ',' } = {}): Doc =>
  docs.length ? group([open, nest([line(flat), ...join(docs, [between, line(' ')])]), line(flat, { before: between }), close]) : open + close;

type Item = readonly [indent: number, broken: boolean, doc: Doc];

/** Does what comes next fit in `room` letters, up to the next new line? */
function fits(room: number, next: readonly Item[], after: readonly Item[]) {
  const stack = [...next];
  for (let rest = after.length; room >= 0; ) {
    const item = stack.pop() ?? after[--rest];
    if (!item) return true;
    const [indent, broken, doc] = item;
    if (typeof doc === 'string') room -= doc.length;
    else if (Array.isArray(doc)) for (let i = doc.length - 1; i >= 0; i--) stack.push([indent, broken, doc[i]!]);
    else if ('text' in doc) room -= doc.text.length;
    else if ('nest' in doc) stack.push([indent, broken, doc.nest]);
    else if ('group' in doc) stack.push([indent, broken, doc.group]);
    else if (broken) return true;
    else room -= doc.line.flat.length;
  }
  return false;
}

export function print(doc: Doc, width: number): Word[] {
  const out: Word[] = [];
  const say = (word: Word) => {
    const last = out.at(-1);
    if (last && !last.to && !last.as && !word.to && !word.as) last.text += word.text;
    else if (word.text) out.push({ ...word });
  };
  const stack: Item[] = [[0, true, doc]];
  for (let at = 0, item; (item = stack.pop()); ) {
    const [indent, broken, now] = item;
    if (typeof now === 'string') (say({ text: now }), (at += now.length));
    else if (Array.isArray(now)) for (let i = now.length - 1; i >= 0; i--) stack.push([indent, broken, now[i]!]);
    else if ('text' in now) (say(now), (at += now.text.length));
    else if ('nest' in now) stack.push([indent + 2, broken, now.nest]);
    else if ('group' in now) stack.push([indent, !fits(width - at, [[indent, false, now.group]], stack), now.group]);
    else {
      const { flat, before = '', after = '' } = now.line;
      if (broken && !before && out.length) out.at(-1)!.text = out.at(-1)!.text.trimEnd();
      say({ text: broken ? `${before}\n${' '.repeat(indent)}${after}` : flat });
      at = broken ? indent + after.length : at + flat.length;
    }
  }
  return out;
}

export const plain = (words: Word[]) => words.map(({ text }) => text).join('');
