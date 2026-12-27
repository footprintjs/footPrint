/**
 * Words that Mermaid reads as a command, also with a number in front of them (`2end`).
 *
 * Measured on 27 December 2026: Mermaid 10.9.3, 11.0.0 and 11.17.2 were given every word of their own flowchart
 * grammar as an id. In all three, these sixteen broke a drawing as soon as an edge touched the stage.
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
 * A stage's id for a drawing: every sign outside `[A-Za-z0-9_]` becomes `_`, and a command word gets `fp_` in front.
 * No other id gets `fp_`, so a drawing without a command word stays the same text.
 */
export function mermaidIdOf(stageId: string): string {
  const id = (stageId || '').replace(/[^a-zA-Z0-9_]/g, '_') || '_';
  return COMMAND_WORDS.has(id.replace(/^\d+/, '')) ? `fp_${id}` : id;
}
