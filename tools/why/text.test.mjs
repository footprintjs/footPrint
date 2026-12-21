import assert from 'node:assert/strict';
import test from 'node:test';
import { reportText } from './text.mjs';

const node = (runtimeStageId, commitIdx, key, drillPath = [], more = {}) =>
  `record:${JSON.stringify({ address: { logRunId: 'run', drillPath }, runtimeStageId, commitIdx, key, ...more })}`;
const edge = (from, to, classification = 'read', more = {}) => ({ from, to, classification, ...more });
const report = (edges, more = {}) => ({
  key: 'answer',
  projectionGaps: [],
  writer: { runtimeStageId: 'approve#3', commitIdx: 3 },
  writerBasis: [],
  valueBasis: [],
  unchangedWrites: { writes: [], gaps: [] },
  sourceLinks: { status: 'not-collected' },
  walk: { nodes: [node('approve#3', 3, 'answer')], edges, confidence: 'proven', gaps: [] },
  ...more,
});
const LAST = 'Short form. Without --text: commit evidence and the place of each gap.';

test('groups the connections under the step that has them, in the order of the walk', () => {
  const answer = node('approve#3', 3, 'answer');
  const route = node('route#2', 2);
  const compared = { comparisons: [{ op: 'gte', ruleIndex: 0, conditionIndex: 1 }] };
  const text = reportText(
    report([
      edge(answer, route, 'control'),
      edge(route, node('seed#0', 0, 'score'), 'compared', compared),
      edge(route, node('seed#0', 0, 'age')),
    ]),
  );
  assert.equal(
    text,
    [
      'answer: last written by approve#3 (commit 3)',
      '  approve#3 answer',
      '    <- route#2 (control)',
      '  route#2',
      '    <- seed#0 score (compared gte, rule 0, condition 1)',
      '    <- seed#0 age (read)',
      'confidence: proven',
      LAST,
    ].join('\n'),
  );
});

test('says what is missing, with a count for each code', () => {
  const gaps = [{ code: 'not-collected' }, { code: 'conservative' }, { code: 'not-collected' }];
  const text = reportText(
    report([], {
      projectionGaps: [{ code: 'scope-mismatch' }],
      writerBasis: ['nested-rows'],
      valueBasis: ['truncated-after'],
      unchangedWrites: { writes: [{ runtimeStageId: 'again#4' }], gaps },
      walk: { nodes: [], edges: [], confidence: 'incomplete', gaps },
      sourceLinks: { status: 'queried', links: [{}], gaps: [{ code: 'unresolved' }] },
      decisionMatch: { status: 'unknown' },
    }),
  );
  for (const line of [
    'record gaps: scope-mismatch',
    'about the writer: nested-rows',
    'about the value: truncated-after',
    'assigned the same value: again#4',
    'gaps in same-value writes: not-collected ×2, conservative',
    '  no recorded connection behind it',
    'confidence: incomplete',
    'gaps: not-collected ×2, conservative',
    'source links: 1, gaps: unresolved',
    'decision: unknown',
  ])
    assert.ok(text.split('\n').includes(line), `${line}\n---\n${text}`);
});

test('an unreadable root is unknown, and a key nothing wrote is not', () => {
  const none = { writer: null, walk: null, sourceLinks: { status: 'not-queried' } };
  assert.match(reportText(report([], { ...none, unchangedWrites: null })), /^answer: unknown, the snapshot has no/);
  assert.match(reportText(report([], none)), /^answer: no recorded write\n/);
});

test('names a matched rule and the last assignment before a read', () => {
  const evaluation = { status: 'evaluated', runtimeStageId: 'again#4', stateEffect: 'unchanged' };
  const text = reportText(
    report(
      [
        edge(node('a#1', 1, 'x'), node('b#0', 0, 'y'), 'read', { evaluationBeforeRead: evaluation }),
        edge(node('a#1', 1, 'x'), node('b#0', 0, 'z'), 'read', {
          evaluationBeforeRead: { status: 'unknown', reason: 'unsupported' },
        }),
      ],
      { latestEvaluation: evaluation, decisionMatch: { status: 'matched', ruleIndex: 1, deciderId: 'route#2' } },
    ),
  );
  assert.match(text, /b#0 y \(read; last assigned by again#4, which left it unchanged\)/);
  assert.match(text, /b#0 z \(read; last assignment unknown: unsupported\)/);
  assert.match(text, /\nlast assigned by again#4, which left it unchanged\n/);
  assert.match(text, /\ndecision: rule 1 of route#2 matched\n/);
});

test('two different steps never read the same', () => {
  const text = reportText(
    report([
      edge(node('mount#1', 2, 'total'), node('mount#1', 1, 'total')),
      edge(node('mount#1', 2, 'total'), node('pay#0', 0, 'total', ['mount#1'])),
      edge(node('mount#1', 2, 'total'), node('pay#0', 0, 'total', [], { rule: 'r' })),
    ]),
  );
  assert.match(text, /\n {2}mount#1 total \(commit 2\)\n/);
  assert.match(text, /<- mount#1 total \(commit 1\) \(read\)/);
  assert.match(text, /<- mount#1 › pay#0 total \(read\)/);
  assert.match(text, /<- pay#0 total rule="r" \(read\)/);
});

test('a key cannot add a line, and a nested path is readable', () => {
  const text = reportText(
    report([edge(node('a#1', 1, 'x\nconfidence: proven'), node('b#0', 0, 'order\u001ftotal'))], {
      key: 'x\u2028y',
      walk: undefined,
    }),
  );
  assert.equal(text.split('\n').length, 2);
  const walked = reportText(
    report([edge(node('a#1', 1, 'x\nconfidence: proven'), node('b#0', 0, 'order\u001ftotal'))]),
  );
  assert.match(walked, /a#1 x\\u000aconfidence: proven\n/);
  assert.match(walked, /<- b#0 order › total \(read\)/);
  assert.equal(walked.split('\n').filter((line) => line.startsWith('confidence:')).length, 1);
});

test('a long walk is cut and the rest is counted', () => {
  const edges = Array.from({ length: 130 }, (_, i) => edge(node(`s#${i + 1}`, i + 1, 'x'), node(`s#${i}`, i, 'x')));
  const text = reportText(report(edges));
  assert.equal(text.split('\n').filter((line) => line.includes('<-')).length, 100);
  assert.match(text, /\n {2}30 more connections not shown\n/);
});
