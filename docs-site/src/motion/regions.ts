/** Cuts what is between two `#region` marks out of a source file, so the page shows the code that really ran. */
export function region(source: string, name: string): string {
  const lines = source.split('\n');
  const from = lines.findIndex((line) => line.trim() === `// #region ${name}`);
  const to = lines.findIndex((line, i) => i > from && line.trim() === '// #endregion');
  if (from < 0 || to < 0) throw new Error(`There is no region "${name}".`);
  const cut = lines.slice(from + 1, to);
  const indent = Math.min(...cut.filter((line) => line.trim()).map((line) => line.search(/\S/)));
  return cut.map((line) => line.slice(indent)).join('\n').trim();
}
