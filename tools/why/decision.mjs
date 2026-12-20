import { pathTo } from 'foottrace/cause';

// The reader admits the rule. Why can report it only on the walk for this question.
// Compare canonical root node IDs, never a branch name or a substring of an address.
export function describeDecision(match, policy, root, graph, start, { nodes, edges }) {
  const unknown = { status: 'unknown' };
  if (match?.status !== 'matched' || policy?.logRunId !== root.address.logRunId) return unknown;
  const { deciderId, deciderCommitIdx, entryId, entryCommitIdx, sourceId, sourceCommitIdx } = match;
  const { key, ruleIndex, conditionIndex } = match;
  const owns = (index, id) =>
    Number.isSafeInteger(index) && typeof id === 'string' && root.commitLog[index]?.runtimeStageId === id;
  if (
    policy.runtimeStageId !== deciderId ||
    policy.key !== key ||
    ![0, 1].includes(policy.trueRuleIndex) ||
    typeof key !== 'string' ||
    ![0, 1].includes(ruleIndex) ||
    conditionIndex !== 0 ||
    !owns(entryCommitIdx, entryId) ||
    !owns(deciderCommitIdx, deciderId) ||
    !owns(sourceCommitIdx, sourceId) ||
    !(sourceCommitIdx < deciderCommitIdx && deciderCommitIdx < entryCommitIdx)
  )
    return unknown;

  const node = (runtimeStageId, commitIdx, key) => graph.nodeId(root.address, { runtimeStageId, commitIdx, key });
  const decider = node(deciderId, deciderCommitIdx);
  const source = node(sourceId, sourceCommitIdx, key);
  const controls = edges.filter(
    (edge) => edge.kind === 'control' && edge.attribution === 'recorded-control' && edge.to === decider,
  );
  if (controls.length !== 1 || !nodes.includes(decider) || !nodes.includes(source)) return unknown;
  const entry = controls[0].from;
  if (!nodes.includes(entry) || !pathTo(edges, start, entry).length) return unknown;
  // A branch entry may itself be the selected writer, or supply a write further back in the walk.
  const entryNode = (path) => node(entryId, entryCommitIdx, path);
  const writes = root.commitLog[entryCommitIdx].trace;
  if (entry !== entryNode() && !writes?.some((row) => entry === entryNode(row.path))) return unknown;

  const reads = edges.filter(
    (edge) =>
      edge.kind === 'data' &&
      edge.attribution === 'recorded-read' &&
      edge.from === decider &&
      edge.comparisons?.some(
        (c) =>
          c.key === key &&
          c.op === 'eq' &&
          c.ruleIndex === ruleIndex &&
          c.conditionIndex === conditionIndex &&
          c.operand === undefined,
      ),
  );
  if (reads.length !== 1 || reads[0].to !== source) return unknown;
  return {
    status: 'matched',
    deciderId,
    deciderCommitIdx,
    entryId,
    entryCommitIdx,
    sourceId,
    sourceCommitIdx,
    key,
    ruleIndex,
    conditionIndex,
  };
}
