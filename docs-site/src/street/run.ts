/** The order, run once with the recorders of the library plugged in. Every part of the page that shows this run asks here. */
import { attempts, metrics, narrative } from 'footprintjs/recorders';
import { controlDepRecorder, inOutRecorder, topologyRecorder } from 'footprintjs/trace';
import { tape } from '../shapes/tape.ts';
import { bell } from './bell.ts';
import { calls } from './calls.ts';
import { orderFlow } from './order.ts';

async function record() {
  const rung: string[] = [];
  const recorders = { story: narrative(), counts: metrics(), reasons: controlDepRecorder(), tries: attempts(), doors: inOutRecorder(), map: topologyRecorder(), bell: bell((total) => rung.push(`ring(${String(total)})`)), calls: calls() };
  return { run: await tape(orderFlow(), { answer: 'Yes', others: Object.values(recorders) }), rung, ...recorders };
}

let once: ReturnType<typeof record> | undefined;
export const recorded = () => (once ??= record());
