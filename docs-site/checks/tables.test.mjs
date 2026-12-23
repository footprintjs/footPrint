/** Which tables change on a phone, and are they still tables that say what each value is? */
import assert from 'node:assert/strict';
import test from 'node:test';
import stackedTables, { fits } from '../scripts/stacked-tables.mjs';

const element = (tagName, children) => ({ tagName, properties: {}, children });
const text = (node) => (typeof node === 'string' ? node : node.children.map(text).join(''));
const row = (tag, cells) => element('tr', cells.map((cell) => element(tag, [cell])));

/** A table after the step, the way the site adds it. */
function built([names, ...rows]) {
  const table = element('table', [element('thead', [row('th', names)]), element('tbody', rows.map((cells) => row('td', cells)))]);
  const hastPlugins = [];
  stackedTables().hooks['astro:config:setup']({ config: { markdown: { processor: { options: { hastPlugins } } } } });
  hastPlugins[0].element.visit(table, { textContent: text, setProperty: (node, name, value) => { node.properties[name] = value; } });
  return table;
}
const everything = (node) => (typeof node === 'string' ? [] : [node, ...node.children.flatMap(everything)]);

const SMALL = [['Name', 'What it holds'], ['reads', 'What a step has read. The words of this column may go on for as many lines as they like.']];
const NAMES = [['Hook', 'Fires when'], ['onSubflowRegistered', 'A subflow is registered']];
const WORDS = [['Case', 'Before', 'Now'], ['Lost log', 'You search in the logs', 'You ask the record of the run'], ['Slow', 'A guess', 'A time']];

test('a table with room for its longest words stays a table, and the build does not touch it', () => {
  assert.ok(fits(SMALL));
  assert.ok(everything(built(SMALL)).every(({ properties }) => !Object.keys(properties).length));
});

test('a long name beside a long word is one table that a phone cannot hold', () => {
  assert.ok(!fits(NAMES));
  assert.ok(fits([NAMES[0], ['onRead', NAMES[1][1]]]), 'a short name fits');
  assert.ok(!fits([['onSubflowRegistered', 'Fires when'], ['x', 'A registration']]), 'the names of the columns count too');
});

test('three columns with too many words in a row are the other one', () => {
  assert.ok(!fits(WORDS));
  assert.ok(fits([WORDS[0], WORDS[2]]), 'few words fit');
});

for (const [what, rows, name] of [['two', NAMES, 'pairs'], ['three', WORDS, 'stacks']]) {
  test(`a table with ${what} columns that does not fit is one of the ${name}, and still a table for a screen reader`, () => {
    const table = built(rows);
    const all = everything(table);
    assert.deepEqual(table.properties, { className: [name], role: 'table' });
    for (const [tag, role] of [['thead', 'rowgroup'], ['tbody', 'rowgroup'], ['tr', 'row'], ['th', 'columnheader'], ['td', 'cell']]) {
      const found = all.filter(({ tagName }) => tagName === tag);
      assert.ok(found.length && found.every(({ properties }) => properties.role === role), `${tag} is a ${role}`);
    }
  });
}

test('each value of a card has the name of its column', () => {
  const named = everything(built(WORDS)).filter(({ tagName }) => tagName === 'td').map(({ properties }) => properties['data-column']);
  assert.deepEqual(named, [...WORDS[0], ...WORDS[0]]);
});
