/** Finds parts of a source file, so that the page shows the code that really ran, and lights up what is at work. */

/** What is between two `#region` marks. */
export function region(source: string, name: string): string {
  const lines = source.split('\n');
  const from = lines.findIndex((line) => line.trim() === `// #region ${name}`);
  const to = lines.findIndex((line, i) => i > from && line.trim() === '// #endregion');
  if (from < 0 || to < 0) throw new Error(`There is no region "${name}".`);
  const cut = lines.slice(from + 1, to);
  const indent = Math.min(...cut.filter((line) => line.trim()).map((line) => line.search(/\S/)));
  return cut.map((line) => line.slice(indent)).join('\n').trim();
}

/** The first and the last line of a part of the code, counted from 0. */
export type Lines = readonly [first: number, last: number];

/**
 * The lines of the smallest pair of brackets around the end of a text. For the name of a step that is the whole call it
 * stands in, and for `loopTo(` it is what stands between its brackets.
 */
export function around(code: string, text: string): Lines {
  const end = code.indexOf(text) + text.length;
  if (end < text.length) throw new Error(`The code has no "${text}".`);
  const search = (from: number, step: 1 | -1, opens: string, closes: string): number => {
    let deep = 0;
    for (let i = from; i >= 0 && i < code.length; i += step) {
      if (opens.includes(code[i]!)) deep += 1;
      else if (closes.includes(code[i]!) && (deep -= 1) < 0) return i;
    }
    throw new Error(`There are no brackets around "${text}".`);
  };
  const line = (at: number) => code.slice(0, at).split('\n').length - 1;
  return [line(search(end - 1, -1, ')]}', '([{')), line(search(end, 1, '([{', ')]}'))];
}
