import { type FlowRecorder, type FlowStageEvent, type TraversalContext, decisionRecord } from '../../index.js';
import { ScenarioUnavailableError } from '../policy.js';

/** Run-independent control facts. Rule indices come only from native decision evidence. */
export type DeliveryEvent = { runtimeStageId: string } & (
  | { hook: 'stage'; name: string; kind: FlowStageEvent['stageType'] }
  | { hook: 'loop'; target: string; iteration: number }
  /** `'none'`: `decide()` gave an id that names no branch, so the chart's default ran and no rule chose it. */
  | { hook: 'decision'; chosen: string; rule: number | 'default' | 'none' | 'unknown' }
  | { hook: 'selection'; selected: readonly string[]; rules: readonly number[] | 'unknown' }
);

export const OBSERVER_ID = 'footprintjs/testing:delivery';

/** A recorder must retain failures explicitly because the engine isolates hook exceptions. */
export function eventLog(limit: number) {
  const events: DeliveryEvent[] = [];
  let refused: string | undefined;
  function record(context: TraversalContext | undefined, project: (id: string) => DeliveryEvent) {
    if (refused) return;
    if (events.length >= limit) {
      refused = 'delivery-event-limit';
      return;
    }
    refused = 'delivery-event-unavailable';
    if (!context?.runtimeStageId) return;
    events.push(project(context.runtimeStageId));
    refused = undefined;
  }

  const recorder: FlowRecorder = {
    id: OBSERVER_ID,
    onStageExecuted: ({ traversalContext, stageName, stageType }) =>
      record(traversalContext, (runtimeStageId) => ({
        hook: 'stage',
        runtimeStageId,
        name: stageName,
        kind: stageType,
      })),
    onLoop: ({ traversalContext, target, iteration }) =>
      record(traversalContext, (runtimeStageId) => ({ hook: 'loop', runtimeStageId, target, iteration })),
    onDecision: ({ traversalContext, chosen, evidence, fellBack }) =>
      record(traversalContext, (runtimeStageId) => ({
        hook: 'decision',
        runtimeStageId,
        chosen,
        rule: !evidence ? 'unknown' : fellBack ? 'none' : decisionRecord(evidence).rule ?? 'default',
      })),
    onSelected: ({ traversalContext, selected, evidence }) =>
      record(traversalContext, (runtimeStageId) => ({
        hook: 'selection',
        runtimeStageId,
        selected: [...selected],
        rules: evidence ? evidence.rules.filter((row) => row.matched).map((row) => row.ruleIndex) : 'unknown',
      })),
  };
  return {
    recorder,
    read(): readonly DeliveryEvent[] {
      if (refused) throw new ScenarioUnavailableError(refused);
      if (!events.some((event) => event.hook === 'stage')) throw new ScenarioUnavailableError('delivery-not-witnessed');
      return events.slice();
    },
  };
}
