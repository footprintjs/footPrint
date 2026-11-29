const assert = require('node:assert/strict');
(async () => {
  const esm = process.argv[2] === 'esm';
  const engine = esm ? await import('footprintjs') : require('footprintjs');
  const kit = esm ? await import('footprintjs/testing') : require('footprintjs/testing');
  const { flowChart, FlowChartExecutor } = engine;
  const { comparePauseResume, runScenario, admitDetachedCheckpoint } = kit;
  for (const name of [
    'runScenario',
    'comparePauseResume',
    'savedReadback',
    'admitDetachedCheckpoint',
    'resumeDetachedCheckpoint',
  ])
    assert.equal(typeof kit[name], 'function', name);
  let resumes = 0;
  const fresh = (arm) => ({
    executor: new FlowChartExecutor(
      flowChart(
        'Start',
        (s) => {
          s.value = 3;
        },
        'start',
      )
        .addPausableFunction(
          'Ask',
          {
            execute(s) {
              if (arm !== 'direct') return { question: 'q' };
              s.answer = true;
            },
            resume(s, answer) {
              resumes++;
              s.answer = answer;
            },
          },
          'ask',
        )
        .build(),
    ),
  });
  const result = await comparePauseResume({
    mode: 'cross',
    maxPauses: 1,
    fresh,
    acceptPause: () => true,
    answer: () => true,
    observe: (snapshot) => snapshot.sharedState,
    assertEqual: (a, b) => assert.deepEqual(a, b),
  });
  assert.equal(result.run.pauses, 1);
  assert.equal(resumes, 1);
  assert.equal(result.run.state.value, 3);
  assert.equal(result.run.state.answer, true);
  resumes = 0;
  await assert.rejects(
    () =>
      runScenario({
        mode: 'same',
        maxPauses: 0,
        fresh: () => fresh('pause'),
        acceptPause: () => true,
        answer: () => true,
      }),
    { reason: 'declared-pause-limit-reached' },
  );
  assert.equal(resumes, 0);
  let getters = 0;
  const detached = {};
  Object.defineProperty(detached, 'state', {
    enumerable: true,
    get() {
      getters++;
      return {};
    },
  });
  assert.equal(admitDetachedCheckpoint(detached).status, 'unavailable');
  assert.equal(getters, 0);
  const original = new Error('consumer setup rejected');
  await assert.rejects(
    () =>
      comparePauseResume({
        mode: 'same',
        maxPauses: 1,
        fresh,
        onController: () => {
          throw original;
        },
        acceptPause: () => true,
        answer: () => true,
        observe: (s) => s.sharedState,
        assertEqual: (a, b) => assert.deepEqual(a, b),
      }),
    (error) => error === original,
  );
  console.log(
    JSON.stringify({
      format: esm ? 'esm' : 'cjs',
      crossPauses: 1,
      zeroBudgetResumes: resumes,
      getters,
      originalError: true,
    }),
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
