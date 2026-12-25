/** Does every link to a sample in the playground lead to that sample? */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const SRC = new URL('../src/', import.meta.url);
const EXAMPLES = new URL('../../examples/', import.meta.url);

/**
 * The samples that the pages link to: the name in the playground, and the example it shows.
 * The playground opens its first sample, "Linear Pipeline", for a name it does not know, so a
 * wrong link looks like a working one. The names are the `id`s in `src/samples/catalog.ts` of
 * github.com/footprintjs/footprint-playground. Look there before you add one here.
 */
const SAMPLES = {
  'combined-narrative': 'runtime-features/combined-recorder/01-narrative.ts',
  'custom-recorder': 'runtime-features/data-recorder/03-custom-recorder.ts',
  decider: 'building-blocks/03-decider.ts',
  'filter-rules': 'build-time-features/decide-select/01-filter-rules.ts',
  'function-rules': 'build-time-features/decide-select/02-function-rules.ts',
  'input-safety': 'errors/input-safety.ts',
  'lazy-subflow': 'building-blocks/07-lazy-subflow.ts',
  linear: 'building-blocks/01-linear.ts',
  'llm-agent-tool': 'integrations/llm-agent-tool.ts',
  loops: 'building-blocks/06-loops.ts',
  'metric-recorder': 'runtime-features/data-recorder/01-metric-recorder.ts',
  'mixed-rules': 'build-time-features/decide-select/03-mixed-rules.ts',
  'pause-linear': 'runtime-features/pause-resume/01-linear.ts',
  'recorder-operations': 'runtime-features/combined-recorder/03-operations.ts',
  'redaction-linear': 'runtime-features/redaction/01-linear.ts',
  'select-parallel': 'build-time-features/decide-select/04-select-parallel.ts',
  selector: 'building-blocks/04-selector.ts',
  'self-openapi': 'build-time-features/self-describing/01-openapi.ts',
  'simple-observer': 'runtime-features/flow-recorder/01-simple-observer.ts',
  'strategy-comparison': 'runtime-features/flow-recorder/09-strategy-comparison.ts',
  'stream-linear': 'runtime-features/streaming/01-linear.ts',
  'structured-errors': 'errors/structured-error-flow.ts',
  subflow: 'building-blocks/05-subflow.ts',
};

const links = readdirSync(SRC, { recursive: true })
  .filter((file) => /\.(mdx?|astro|ts)$/.test(file))
  .flatMap((file) => [...readFileSync(new URL(file, SRC), 'utf8').matchAll(/footprint-playground\/samples\/([\w-]*)/g)].map(([, name]) => ({ file, name })));

test('every linked sample is one that the playground has', () => {
  assert.ok(links.length, 'no link to a sample was found');
  assert.deepEqual(links.filter(({ name }) => !Object.hasOwn(SAMPLES, name)), []);
});

test('the list holds only samples that a page links to, each with its example', () => {
  const linked = new Set(links.map(({ name }) => name));
  assert.deepEqual(Object.keys(SAMPLES).filter((name) => !linked.has(name)), []);
  assert.deepEqual(Object.values(SAMPLES).filter((file) => !existsSync(new URL(file, EXAMPLES))), []);
});
