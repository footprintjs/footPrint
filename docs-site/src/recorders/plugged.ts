/** One run with four recorders plugged in, and what each of them has when the run is over. */
import { FlowChartExecutor } from 'footprintjs';
import { metrics, narrative } from 'footprintjs/recorders';
import { controlDepRecorder } from 'footprintjs/trace';
import { fork } from '../kinds/charts.ts';
import { sure } from '../kinds/tape.ts';
import { own } from './mine.ts';

export async function plugged(total: number) {
  const [story, counts, reasons] = [narrative(), metrics(), controlDepRecorder()];
  const texts: string[] = [];
  const executor = new FlowChartExecutor(fork);
  for (const recorder of [story, counts, reasons, own((message) => void texts.push(message))]) executor.attachCombinedRecorder(recorder);
  await executor.run({ input: { total } });

  const [reason] = reasons.getDecisions();
  const rule = reason?.evidence?.rules.find(({ matched }) => matched);
  const [saw] = rule?.type === 'filter' ? rule.conditions : [];
  const why = reasons.lookup('express#2');
  sure('the four recorders', Boolean(reason && rule && saw && why) && texts.length === 1);
  return {
    story: story.getEntries().map(({ text }) => text.trim().replace(/^\[[^\]]+\]: /, '')),
    counts: { reads: counts.reads(), writes: counts.writes(), commits: counts.commits() },
    reasons: [
      `${reason!.deciderRuntimeStageId} chose ${reason!.chosen}.`,
      `The rule: ${rule!.label}. ${saw!.key} was ${saw!.actualSummary} ${saw!.result ? '✓' : '✗'}`,
      `express#2 ran because of ${why!.deciderId}.`,
    ],
    mine: texts,
  };
}
