/** The id a stage gets in a Mermaid drawing (`mermaidIdOf.ts`), on its own. */
import { describe, expect, it } from 'vitest';

import { mermaidIdOf } from '../../../../src/lib/runner/mermaidIdOf';

describe('mermaidIdOf', () => {
  // Each of these broke a drawing with an edge in Mermaid 10.9.3, 11.0.0 and 11.17.2.
  it.each([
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
  ])('puts fp_ in front of the command word %s', (word) => expect(mermaidIdOf(word)).toBe(`fp_${word}`));

  it('also does so when a number stands in front, because Mermaid reads the number and then the command', () => {
    expect(mermaidIdOf('2end')).toBe('fp_2end');
    expect(mermaidIdOf('10-self')).toBe('fp_10_self');
  });

  it.each(['call-model', 'end_call', 'ending', 'end2', '2-end', 'default', 'direction', 'Call', 'END', 'x', '1', 'TD'])(
    'leaves %s alone, because Mermaid reads it as an id',
    (id) => expect(mermaidIdOf(id)).toBe(id.replace('-', '_')),
  );

  it('looks at the id as it is drawn, after the other signs are replaced', () => {
    expect(mermaidIdOf('.self')).toBe('fp__self');
    expect(mermaidIdOf('check/order 1')).toBe('check_order_1');
    expect(mermaidIdOf('')).toBe('_');
  });
});
