/** One run, told to three tools while it goes on, and what each of them got. */
import { flowChart, FlowChartExecutor } from 'footprintjs';
import { clock } from '../kinds/clock.ts';
import { sure } from '../kinds/tape.ts';
import type { Told } from './board.ts';
import { translate } from './translator.ts';

/** The steps of the flow, how long each one takes on our clock, in ms, and what the customer reads when it is done. */
const STEPS = [['Stock', 30, 'We have it.'], ['Pay', 45, 'Paid. Thank you!'], ['Pack', 35, 'Packed.'], ['Ship', 40, 'On its way!']] as const;

export async function told(): Promise<Told[]> {
  const time = clock();
  const [spans, lines, words, over] = [[] as { name: string; ms: number }[], [] as string[], [] as string[], [] as number[]];
  const translator = translate({
    tracer: { startSpan: (name) => { const from = Date.now(); return { end: () => void spans.push({ name, ms: Date.now() - from }) }; } },
    logs: { info: (line) => void lines.push(JSON.stringify(line)) },
    screen: { show: (text) => void words.push(text ?? '') },
  }, Object.fromEntries(STEPS.map(([name, , says]) => [name, says])));
  const step = (name: string, ms: number) => [name, async () => { await time.wait(ms); }, name.toLowerCase()] as const;
  const [first, ...others] = STEPS.map(([name, ms]) => step(name, ms));
  let flow = flowChart(...first!);
  for (const other of others) flow = flow.addFunction(...other);
  const executor = new FlowChartExecutor(flow.build());
  executor.attachCombinedRecorder(translator);
  // the last to hear it, so it sees that each tool has its shape before the next step begins
  executor.attachCombinedRecorder({ id: 'last', onStageEnd: () => void over.push(Math.min(spans.length, lines.length, words.length)) });
  await time.run(() => executor.run({ input: {} }));
  sure('translate', over.join() === '1,2,3,4' && spans.every(({ name, ms }, i) => name === STEPS[i]![0] && ms === STEPS[i]![1]));
  return spans.map(({ name, ms }, i) => ({ step: name, ms, span: `span ${name} ${ms}ms`, line: lines[i]!, words: words[i]! }));
}
