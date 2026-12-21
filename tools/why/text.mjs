/**
 * `why --text`: the report of `inspect.mjs` in a few lines, for a person or a model with little room.
 *
 * It reads only the report, so it can say nothing the JSON does not, and like the JSON it holds no state value.
 * What it leaves out (commit evidence, the place of each gap) it says it leaves out.
 */

/** Connections printed. A long loop can have thousands; the rest are counted. */
const MAX_CONNECTIONS = 100;

/** One line stays one line: a key or an id is any string, so a control character is spelled out. */
function shown(text) {
  return String(text)
    .replaceAll('\u001f', ' › ')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

const PREFIX = 'record:';

/** `ratio#1 ratio`, with the mount path before it for a step inside a sub-flowchart. */
function nodeName(id) {
  if (!id.startsWith(PREFIX)) return shown(id);
  try {
    const { address, runtimeStageId, commitIdx, key, ...rest } = JSON.parse(id.slice(PREFIX.length));
    const parts = [...address.drillPath, runtimeStageId].map(shown).join(' › ');
    const more = Object.entries(rest).map(([name, value]) => ` ${name}=${shown(JSON.stringify(value))}`);
    return `${parts}${key === undefined ? '' : ` ${shown(key)}`}${more.join('')}`;
  } catch {
    return shown(id);
  }
}

/** Short names, with the commit added where two different nodes would read the same. */
function namesOf(ids) {
  const byName = Map.groupBy(ids, nodeName);
  const commit = (id) => /"commitIdx":(\d+)/.exec(id)?.[1] ?? '?';
  return new Map(
    ids
      .map((id) => [id, nodeName(id)])
      .map(([id, name]) => (byName.get(name).length > 1 ? [id, `${name} (commit ${commit(id)})`] : [id, name])),
  );
}

function evaluationText(evaluation) {
  if (evaluation.status !== 'evaluated') return `last assignment unknown: ${shown(evaluation.reason)}`;
  return `last assigned by ${shown(evaluation.runtimeStageId)}, which left it ${shown(evaluation.stateEffect)}`;
}

/** `compared gte, rule 0, condition 0` */
function relation({ classification, comparisons = [], evaluationBeforeRead }) {
  const checks = comparisons.map(({ op, ruleIndex, conditionIndex, operand }) =>
    [
      shown(op),
      ...(ruleIndex === undefined ? [] : [`rule ${ruleIndex}`]),
      ...(conditionIndex === undefined ? [] : [`condition ${conditionIndex}`]),
      ...(operand ? [operand] : []),
    ].join(', '),
  );
  const text = [classification, checks.join('; ')].filter(Boolean).join(' ');
  return evaluationBeforeRead ? `${text}; ${evaluationText(evaluationBeforeRead)}` : text;
}

/** `not-collected ×7, conservative ×3` */
function countedCodes(gaps) {
  const counts = new Map();
  for (const { code } of gaps) counts.set(code, (counts.get(code) ?? 0) + 1);
  return [...counts].map(([code, count]) => (count > 1 ? `${shown(code)} ×${count}` : shown(code))).join(', ');
}

function walkLines({ nodes, edges, confidence, gaps }) {
  const names = namesOf([...new Set([...nodes, ...edges.flatMap(({ from, to }) => [from, to])])]);
  const lines = [];
  let from;
  for (const edge of edges.slice(0, MAX_CONNECTIONS)) {
    if (edge.from !== from) lines.push(`  ${names.get(edge.from)}`);
    from = edge.from;
    lines.push(`    <- ${names.get(edge.to)} (${relation(edge)})`);
  }
  if (edges.length === 0) lines.push('  no recorded connection behind it');
  if (edges.length > MAX_CONNECTIONS) lines.push(`  ${edges.length - MAX_CONNECTIONS} more connections not shown`);
  lines.push(`confidence: ${confidence}`);
  if (gaps.length > 0) lines.push(`gaps: ${countedCodes(gaps)}`);
  return lines;
}

/** The answer of `inspectSnapshotKey` as short text. */
export function reportText(report) {
  const { key, writer, walk, unchangedWrites, sourceLinks, decisionMatch, latestEvaluation } = report;
  const lines = [];
  if (writer) lines.push(`${shown(key)}: last written by ${shown(writer.runtimeStageId)} (commit ${writer.commitIdx})`);
  else if (unchangedWrites) lines.push(`${shown(key)}: no recorded write`);
  else lines.push(`${shown(key)}: unknown, the snapshot has no readable root record`);

  if (report.projectionGaps.length > 0) lines.push(`record gaps: ${countedCodes(report.projectionGaps)}`);
  if (report.writerBasis?.length > 0) lines.push(`about the writer: ${report.writerBasis.map(shown).join(', ')}`);
  if (report.valueBasis?.length > 0) lines.push(`about the value: ${report.valueBasis.map(shown).join(', ')}`);
  if (unchangedWrites?.writes.length > 0)
    lines.push(`assigned the same value: ${unchangedWrites.writes.map((w) => shown(w.runtimeStageId)).join(', ')}`);
  if (unchangedWrites?.gaps.length > 0) lines.push(`gaps in same-value writes: ${countedCodes(unchangedWrites.gaps)}`);
  if (latestEvaluation) lines.push(evaluationText(latestEvaluation));
  if (walk) lines.push(...walkLines(walk));
  if (sourceLinks.status === 'queried') {
    const gaps = sourceLinks.gaps.length > 0 ? `, gaps: ${countedCodes(sourceLinks.gaps)}` : '';
    lines.push(`source links: ${sourceLinks.links.length}${gaps}`);
  }
  if (decisionMatch)
    lines.push(
      decisionMatch.status === 'matched'
        ? `decision: rule ${decisionMatch.ruleIndex} of ${shown(decisionMatch.deciderId)} matched`
        : 'decision: unknown',
    );
  lines.push('Short form. Without --text: commit evidence and the place of each gap.');
  return lines.join('\n');
}
