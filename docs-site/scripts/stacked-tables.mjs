/**
 * Tables on a phone. A table that a narrow window cannot hold gets a name that tells the styles (src/styles/custom.css) what
 * to do where there is no room for it. `pairs`: two columns, the second one goes under the first. `stacks`: more columns, a row
 * becomes a card, so the build writes the name of its column on each value. A browser may forget that this is a table when it is
 * not drawn as one: the roles say so.
 *
 * What a narrow window holds, in letters: a row of three or more columns, and the longest words of all columns side by side.
 */
const ROW = 60;
const WORDS = 32;
const GAP = 4; // the space between two columns

const inside = (node, tag) => node.children.filter((child) => child.tagName === tag);
const longest = (texts) => Math.max(...texts.map((text) => text.length));

/** Is there room for this table? `rows` holds the words of each cell, the names of the columns first. */
export function fits([names, ...rows]) {
  const columns = names.map((_, i) => longest([names, ...rows].flatMap((row) => row[i].split(/[\s/–—-]+/))));
  const words = columns.reduce((sum, column) => sum + column, GAP * (columns.length - 1));
  return words <= WORDS && (names.length < 3 || longest(rows.map((row) => row.join(' '))) <= ROW);
}

const plugin = {
  name: 'stacked-tables',
  element: {
    filter: ['table'],
    visit(table, ctx) {
      const [head, body] = [inside(table, 'thead')[0], inside(table, 'tbody')[0]];
      if (!head || !body) return;
      const top = inside(head, 'tr')[0];
      const names = inside(top, 'th');
      const rows = inside(body, 'tr').map((row) => ({ row, cells: inside(row, 'td') }));
      if (fits([names, ...rows.map(({ cells }) => cells)].map((cells) => cells.map((cell) => ctx.textContent(cell))))) return;
      const cards = names.length > 2;
      const role = (node, name) => ctx.setProperty(node, 'role', name);
      ctx.setProperty(table, 'className', [cards ? 'stacks' : 'pairs']);
      role(table, 'table');
      for (const part of [head, body]) role(part, 'rowgroup');
      for (const { row, cells } of [{ row: top, cells: [] }, ...rows]) {
        role(row, 'row');
        cells.forEach((cell, i) => {
          role(cell, 'cell');
          if (cards) ctx.setProperty(cell, 'data-column', ctx.textContent(names[i]));
        });
      }
      for (const name of names) role(name, 'columnheader');
    },
  },
};

/** Every page that is written in Markdown gets the step, in the place where the docs theme adds its own. */
export default function stackedTables() {
  return { name: plugin.name, hooks: { 'astro:config:setup': ({ config }) => { config.markdown.processor.options.hastPlugins.push(plugin); } } };
}
