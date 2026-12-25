import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const folder = await mkdtemp(join(tmpdir(), 'footprint-'));
const file = join(folder, 'orders.jsonl');
// In an app: const file = 'orders.jsonl';
// #region code
import { flowChart, FlowChartExecutor } from 'footprintjs';
import { fileSink, readRecordFile } from 'footprintjs/sinks';

const chart = flowChart<{ total: number; paid: boolean }>('Add up', (scope) => {
  scope.total = 149;
}, 'add')
  .addFunction('Charge the card', (scope) => {
    scope.paid = true;
  }, 'charge')
  .build();

const sink = fileSink(file); // such as 'orders.jsonl'
await new FlowChartExecutor(chart, { sink }).run();

await sink.close();
const { entries } = readRecordFile(file); // also after a crash
// #endregion
import { asCode } from './as-code.ts';

await rm(folder, { recursive: true });
const lines = entries as readonly { kind: string; bundle?: { stage: string; overwrite: object } }[];
export const answer = { title: 'What is in the file', lines: lines.map(({ kind, bundle }) => [kind.padEnd(6), bundle?.stage, bundle && asCode(bundle.overwrite)].filter(Boolean).join('  ').trim()) };
