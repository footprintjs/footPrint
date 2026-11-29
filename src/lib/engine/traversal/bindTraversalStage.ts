import { type RunFrame, bindStageRunFrame } from '../../memory/RunFrame.js';
import type { StageContext } from '../../memory/StageContext.js';
import type { StageNode } from '../graph/StageNode.js';
import { terminalLegs } from '../terminalDispositionPort.js';
import type { TraversalStamp } from '../traversalContext.js';

export function bindTraversalStage(
  context: StageContext,
  frame: RunFrame | undefined,
  node: StageNode,
  stamp: TraversalStamp,
): void {
  if (!frame) return;
  bindStageRunFrame(context, frame.stage(stamp));
  terminalLegs.get(frame.runtime)?.visit(node);
}
