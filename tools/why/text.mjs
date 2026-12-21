/**
 * `why --text`: the report of `inspect.mjs` in a few lines, for a person or a model with little room.
 *
 * It reads only the report, so it can say nothing the JSON does not, and like the JSON it holds no state value.
 * It leaves things out, and its last line says that the JSON holds more.
 */

/** Connections, and steps in one list, printed. A long loop can have thousands; the rest are counted. */
const MAX_CONNECTIONS = 100;
const MAX_LISTED = 10;

/** One line stays one line, in the order it was written: a key or an id is any string, so a control or format
 * character is spelled out. */
function shown(text) {
  return String(text)
    .replaceAll('\u001f', ' › ')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) =>
      Array.from({ length: c.length }, (_, i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, '0')}`).join(''),
    );
}

/** `again#4, again#6 and 290 more` */
function listed(items) {
  const rest = items.length - MAX_LISTED;
  return items.slice(0, MAX_LISTED).map(shown).join(', ') + (rest > 0 ? ` and ${rest} more` : '');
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

/** `2, 1 of them only declared`: a link the run did not witness is a claim. */
function countedLinks(links) {
  const declared = links.filter(({ standing }) => standing === 'declared').length;
  return declared > 0 ? `${links.length}, ${declared} of them only declared` : `${links.length}`;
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
  // Not "nothing was recorded": a walk stopped at a limit has no connection either, and a gap below says why.
  if (edges.length === 0) lines.push('  the walk holds no connection');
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
    lines.push(`assigned the same value: ${listed(unchangedWrites.writes.map((w) => w.runtimeStageId))}`);
  if (unchangedWrites?.gaps.length > 0) lines.push(`gaps in same-value writes: ${countedCodes(unchangedWrites.gaps)}`);
  if (latestEvaluation) lines.push(evaluationText(latestEvaluation));
  if (walk) lines.push(...walkLines(walk));
  if (sourceLinks.status === 'queried') {
    const gaps = sourceLinks.gaps.length > 0 ? `, gaps: ${countedCodes(sourceLinks.gaps)}` : '';
    lines.push(`source links: ${countedLinks(sourceLinks.links)}${gaps}`);
  }
  if (decisionMatch)
    lines.push(
      decisionMatch.status === 'matched'
        ? `decision: rule ${decisionMatch.ruleIndex} of ${shown(decisionMatch.deciderId)} matched`
        : 'decision: unknown',
    );
  lines.push('Short form. The JSON (without --text) holds more, such as the evidence for each connection.');
  return lines.join('\n');
}
