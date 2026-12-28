/** What is in the file of a run while its third step is at work. The Features page and the picture of its feature show it. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { decide, flowChart, FlowChartExecutor } from 'footprintjs';
import { fileSink, readRecordFile } from 'footprintjs/sinks';
import { readStoredRecord } from 'foottrace';
import { sure } from '../kinds/tape.ts';

interface Checkout { amount: number; card: string; paid: boolean; way: string }
const INPUT = { total: 149, cardNumber: '4242 4242 4242 4242' } as const;
const checkout = (inShip: () => Promise<void>) =>
  flowChart<Checkout>('Order', (scope) => {
    const { total, cardNumber } = scope.$getArgs<typeof INPUT>();
    scope.amount = total;
    scope.card = cardNumber;
  }, 'order')
    .addFunction('Charge', (scope) => { scope.paid = true; }, 'charge').retry({ attempts: 3 })
    .addDeciderFunction('Ship', async (scope) => {
      await inShip();
      return decide(scope, [{ when: { amount: { gt: 100 } }, then: 'air', label: 'Big order' }], 'road');
    }, 'ship')
    .addFunctionBranch('air', 'By air', (scope) => { scope.way = 'by air'; })
    .addFunctionBranch('road', 'By road', (scope) => { scope.way = 'by road'; })
    .end()
    .build();

/**
 * Another reader opens the file for this, and nobody asked the sink to hurry. So it is also what is left when the program
 * is killed at that moment.
 */
export async function killed() {
  const folder = await mkdtemp(join(tmpdir(), 'footprint-'));
  const file = join(folder, 'orders.jsonl');
  type Entry = { kind: string; bundle?: { stage: string; overwrite: object }; data?: { record: { attempt: number; outcome: string } } };
  const read = () => readRecordFile(file).entries as unknown as readonly Entry[];
  try {
    let left: readonly Entry[] = [];
    // the lines are written beside the run, so on a busy computer the last of the four may need a moment
    const inShip = async () => { for (let i = 0; i < 2000 && left.length < 4; i += 1) { left = read(); await sleep(5); } };
    const sink = fileSink(file);
    await new FlowChartExecutor(checkout(inShip), { sink }).run({ input: INPUT });
    await sink.close();
    const [log] = readStoredRecord(left).logs.values();
    sure('killed', log?.complete === false && read().at(-1)?.kind === 'closed');
    return {
      lines: left.map(({ kind, bundle, data }) => ({ kind, of: bundle?.stage ?? (data ? `try ${data.record.attempt}` : ''), tells: bundle ? Object.keys(bundle.overwrite).join(', ') : data?.record.outcome ?? '' })),
      done: left.flatMap(({ bundle }) => bundle?.stage ?? []),
      during: 'Ship',
    };
  } finally {
    await rm(folder, { recursive: true });
  }
}
