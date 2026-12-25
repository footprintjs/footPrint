/** What a feature shows of a real run: its code, and what the run answered. A kind of flow has a chart that ran for its picture. Every other feature has a small program of its own, which runs here. */
import source from '../kinds/charts.ts?raw';
import { KINDS } from '../kinds/kinds.ts';
import { said } from '../kinds/said.ts';
import { codeOfKind, codeOfSample, type Code } from './code.ts';
import type { Feature } from './list.ts';

export interface Ran extends Code {
  readonly title: string;
  readonly lines: readonly string[];
  /** The lines are sentences of the narrative, and not the answer of a program. */
  readonly told: boolean;
  /** One more thing that this kind of flow can do. */
  readonly also?: string;
}
async function run({ slug, name, kind }: Feature): Promise<Ran> {
  if (kind) return { ...codeOfKind(source, kind), title: 'What the run wrote down', lines: await said(kind), told: true, also: KINDS.find(({ id }) => id === kind)!.also };
  const file = `./samples/${slug}.ts`;
  const sample = import.meta.glob<{ answer: { title: string; lines: string[] } }>('./samples/*.ts')[file];
  const text = import.meta.glob<string>('./samples/*.ts', { query: '?raw', import: 'default' })[file];
  if (!sample || !text) throw new Error(`The feature “${name}” has no code. Write ${file}.`);
  return { ...codeOfSample(await text()), ...(await sample()).answer, told: false };
}
/** The page and its plain text show the same run. */
const runs = new Map<string, Promise<Ran>>();
export function ran(feature: Feature): Promise<Ran> {
  const one = runs.get(feature.slug) ?? run(feature);
  runs.set(feature.slug, one);
  return one;
}
