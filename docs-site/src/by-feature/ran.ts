/** What a feature shows of a real run: its code, and what the run answered. A kind of flow has a chart that ran for its picture. Every other feature has a small program of its own, which runs here. */
import source from '../kinds/charts.ts?raw';
import { KINDS } from '../kinds/kinds.ts';
import { said } from '../kinds/said.ts';
import { region } from '../model/region.ts';
import type { Feature } from './list.ts';

export interface Ran {
  readonly code: string;
  /** What this code imports, when the page does not show it. */
  readonly needs?: string;
  readonly title: string;
  readonly lines: readonly string[];
  /** The lines are sentences of the narrative, and not the answer of a program. */
  readonly told: boolean;
  /** One more thing that this kind of flow can do. */
  readonly also?: string;
}
export async function ran({ slug, name, kind }: Feature): Promise<Ran> {
  if (kind) {
    const code = region(source, kind);
    const names = /^import \{ (.+) \} from 'footprintjs';$/m.exec(source)![1]!.split(', ').filter((one) => new RegExp(`\\b${one}\\b`).test(code));
    return { code, needs: `import { ${names.join(', ')} } from 'footprintjs';`, title: 'What the run wrote down', lines: await said(kind), told: true, also: KINDS.find(({ id }) => id === kind)!.also };
  }
  const file = `./samples/${slug}.ts`;
  const sample = import.meta.glob<{ answer: { title: string; lines: string[] } }>('./samples/*.ts')[file];
  const text = import.meta.glob<string>('./samples/*.ts', { query: '?raw', import: 'default' })[file];
  if (!sample || !text) throw new Error(`The feature “${name}” has no code. Write ${file}.`);
  return { code: region(await text(), 'code'), ...(await sample()).answer, told: false };
}
