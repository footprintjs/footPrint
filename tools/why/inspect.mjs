import { commitValueAtWithBasis, findLastWriterWithBasis, findUnchangedWrites } from 'foottrace';
import * as cause from 'foottrace/cause';
import { classifyEdge, createRecordGraph, explain, recordScopesFromSnapshot } from 'foottrace/cause';
import { describeDecision } from './decision.mjs';

// This is the last assignment at a particular point, separate from the
// earlier commit that supplied the actual value. Never spread raw evidence.
function describeEvaluation(evaluation) {
  if (evaluation?.status !== 'evaluated') return { status: 'unknown', reason: evaluation?.reason ?? 'unsupported' };
  const { stateEffect, key, op, commitIdx, runtimeStageId, attemptId } = evaluation;
  const inputs = evaluation.inputs.map(({ operand, key, segment, ordinal, nodeId }) => ({
    operand,
    key,
    segment,
    ordinal,
    ...(nodeId && { nodeId }),
  }));
  return { status: 'evaluated', stateEffect, key, op, commitIdx, runtimeStageId, attemptId, inputs };
}

// Keep this command value-free even if the reader adds fields to a comparison.
function describeEdge(edge, evaluations) {
  const { from, to, kind, attribution, evidence } = edge;
  const classification = classifyEdge(edge);
  const description = { from, to, kind, attribution, evidence, classification };
  if (classification === 'compared') {
    description.comparisons = edge.comparisons.map(({ op, ruleIndex, conditionIndex, operand }) => ({
      op,
      ruleIndex,
      conditionIndex,
      ...(['left', 'right', 'both'].includes(operand) ? { operand } : {}),
    }));
  }
  if (evaluations && attribution === 'recorded-read' && !edge.comparisons?.some((c) => c.operand)) {
    description.evaluationBeforeRead = describeEvaluation(evaluations.beforeRead(from, to, evidence));
  }
  return description;
}

/** Explain the final recorded value of one key in a saved FootPrint root snapshot. */
export async function inspectSnapshotKey(snapshot, key, sourceLinks, decisionPolicy) {
  const optedIn = decisionPolicy !== undefined;
  const {
    scopes,
    gaps: projectionGaps,
    decisionMatch,
  } = recordScopesFromSnapshot(snapshot, optedIn ? { decisionPolicy } : undefined);
  const root = scopes.find((scope) => scope.address.drillPath.length === 0);
  const report = {
    key,
    projectionGaps,
    writer: null,
    unchangedWrites: null,
    walk: null,
    sourceLinks: { status: 'not-queried' },
    ...(optedIn && { decisionMatch: { status: 'unknown' } }),
  };
  if (!root) return report;

  const { writer, basis } = findLastWriterWithBasis(root.commitLog, key);
  report.writerBasis = basis;
  report.valueBasis = commitValueAtWithBasis(root.commitLog, root.commitLog.length - 1, key, {
    initialState: root.initialState ?? undefined,
  }).basis;
  report.unchangedWrites = findUnchangedWrites(
    {
      commitLog: root.commitLog,
      executionTree: snapshot.executionTree,
      runId: snapshot.runId,
      logAddress: root.address,
    },
    key,
  );
  let evaluations;
  if (root.commitLog.some((bundle) => Object.hasOwn(bundle, 'unchangedSets'))) {
    evaluations = cause.recordEvaluations?.(root) ?? { latest: () => undefined, beforeRead: () => undefined };
    report.latestEvaluation = describeEvaluation(evaluations.latest(key));
  }
  if (!writer) return report;

  const commitIdx = root.commitLog.indexOf(writer);
  const runtimeStageId = writer.runtimeStageId;
  report.writer = { runtimeStageId, commitIdx };

  // An explicitly supplied inventory applies only to the local snapshot's root.
  // Child scopes still use the normal graph rules and need their own inventory and policy.
  const graph = createRecordGraph(
    scopes.map((scope) => (scope === root && sourceLinks !== undefined ? { ...scope, sourceLinks } : scope)),
    sourceLinks === undefined
      ? {}
      : {
          sourceLinkPolicy: ({ address }) =>
            address.logRunId === root.address.logRunId && address.drillPath.length === 0,
        },
  );
  const nodeId = graph.nodeId(root.address, { runtimeStageId, commitIdx, key });
  const { backward } = await explain(graph, nodeId, { includeBackward: true, impact: { maxCalls: 1 } });
  if (optedIn) report.decisionMatch = describeDecision(decisionMatch, decisionPolicy, root, graph, nodeId, backward);
  const { nodes, edges, confidence, gaps, sourceLinks: links = [], sourceLinkGaps = [] } = backward;
  report.walk = {
    ...(evaluations && { basis: 'state-changes' }),
    nodes,
    edges: edges.map((edge) => describeEdge(edge, evaluations)),
    confidence,
    gaps,
  };
  report.sourceLinks =
    sourceLinks === undefined ? { status: 'not-collected' } : { status: 'queried', links, gaps: sourceLinkGaps };
  return report;
}
