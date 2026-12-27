/**
 * Words that Mermaid reads as a command. A stage with one of these ids broke the whole drawing.
 *
 * Measured on 27 December 2026: Mermaid 10.9.3, 11.0.0 and 11.17.2 were given every word of their own flowchart
 * grammar as an id, alone, at both ends of an edge and as a loop target. These sixteen failed in all three.
 */
const COMMAND_WORDS: ReadonlySet<string> = new Set([
  '_blank',
  '_parent',
  '_self',
  '_top',
  'call',
  'class',
  'classDef',
  'click',
  'end',
  'flowchart',
  'graph',
  'href',
  'interpolate',
  'linkStyle',
  'style',
  'subgraph',
]);

/**
 * A stage's id as Mermaid can read it: only `[A-Za-z0-9_]`, and `fp_` in front of a command word.
 * Every other id stays as it is, so drawings that people have saved do not change.
 */
export function mermaidIdOf(stageId: string): string {
  const id = (stageId || '').replace(/[^a-zA-Z0-9_]/g, '_') || '_';
  return COMMAND_WORDS.has(id) ? `fp_${id}` : id;
}
