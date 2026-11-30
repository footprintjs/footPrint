const assert = require('node:assert/strict');

const cases = [
  ...['bind', 'author'].flatMap((door) =>
    ['early-proved', 'early-unproved', 'after', 'during', 'failed-attempt', 'sealed'].map((order) => [door, order]),
  ),
  ['ordinary', 'ordinary'],
];

async function runEnrollment(api, door, order) {
  const { flowChart, FlowChartExecutor, authorStageSource, bindStagePrelude, buildStageBound } = api;
  const counts = { recorder: 0, body: 0, prelude: 0 };
  const before = () => {
    counts.prelude++;
  };
  const leafBuilder = flowChart(
    'Write',
    () => {
      counts.body++;
      return 7;
    },
    'write',
  );
  const leaf = (order === 'early-proved' ? authorStageSource(leafBuilder) : leafBuilder).build();
  const parent = flowChart('Parent', () => undefined, 'parent');
  const enroll = (builder) => (door === 'bind' ? bindStagePrelude(builder, before) : authorStageSource(builder));
  let enrollment;
  let mountError;
  let firstAttemptError;
  let hadDefinitionBeforeEnrollment;
  let result;
  let published = false;

  function attemptEnrollment() {
    try {
      enroll(parent);
      enrollment = 'accepted';
    } catch (failure) {
      enrollment = failure.message;
    }
  }

  try {
    if (order.startsWith('early')) attemptEnrollment();
    parent.attachStructureRecorder({
      id: 's5-compiler-enrollment-order',
      onSubflowMounted(event) {
        if (event.subflowId !== 'leaf') return;
        counts.recorder++;
        if (order === 'during') attemptEnrollment();
      },
    });
    if (order === 'failed-attempt') {
      parent.addFunction('Occupied', () => undefined, 'occupied');
      try {
        parent.addSubFlowChartNext('occupied', leaf, 'Rejected leaf');
      } catch (failure) {
        firstAttemptError = failure.message;
      }
      hadDefinitionBeforeEnrollment = parent._subflowDefs.size > 0;
    } else {
      parent.addSubFlowChartNext('leaf', leaf, 'Leaf', { outputMapper: (answer) => ({ result: answer }) });
    }
    if (order === 'sealed') parent.build();
    if (['after', 'sealed', 'failed-attempt'].includes(order)) attemptEnrollment();

    let executionChart;
    if (enrollment === 'accepted' && door === 'author') {
      const source = parent.build();
      const outer = bindStagePrelude(
        flowChart('Outer', () => undefined, 'outer'),
        before,
      );
      outer.addSubFlowChartNext('source', source, 'Compiled source');
      executionChart = buildStageBound(outer);
    } else {
      executionChart = enrollment === 'accepted' ? buildStageBound(parent) : parent.build();
    }
    published = true;
    const executor = new FlowChartExecutor(executionChart);
    await executor.run();
    result = executor.getSnapshot().sharedState.result;
  } catch (failure) {
    mountError = failure.message;
  }
  return {
    door,
    order,
    counts,
    enrollment,
    firstAttemptError,
    hadDefinitionBeforeEnrollment,
    result,
    published,
    mountError,
  };
}

function assertEnrollment(row) {
  const { door, order, enrollment, counts, published, mountError, result } = row;
  if (order === 'early-unproved') {
    assert.equal(enrollment, 'accepted');
    assert.equal(published, false);
    assert.deepEqual(counts, { body: 0, recorder: 0, prelude: 0 });
    assert.match(mountError, /declaration unavailable/);
    return;
  }
  assert.equal(mountError, undefined);
  assert.equal(published, true);
  if (order === 'early-proved') {
    assert.equal(enrollment, 'accepted');
    assert.deepEqual(counts, { body: 1, recorder: 1, prelude: door === 'bind' ? 2 : 3 });
    if (door === 'bind') assert.equal(result, 7);
  } else if (order === 'failed-attempt') {
    assert.match(row.firstAttemptError, /already used by another stage or mount/);
    assert.equal(row.hadDefinitionBeforeEnrollment, false);
    assert.match(enrollment, /declaration unavailable/);
    assert.deepEqual(counts, { body: 0, recorder: 0, prelude: 0 });
  } else {
    if (order === 'sealed') assert.match(enrollment, /sealed by build/);
    if (order === 'during' || order === 'after') assert.match(enrollment, /declaration unavailable/);
    assert.deepEqual(counts, { body: 1, recorder: 1, prelude: 0 });
    assert.equal(result, 7);
  }
}

module.exports = { cases, assertEnrollment, runEnrollment };
