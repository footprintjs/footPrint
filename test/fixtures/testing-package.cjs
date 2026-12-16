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
    'compareDelivery',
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
  const observations = await kit.compareDelivery({
    fresh: () => fresh('direct'),
    observe: (snapshot) => snapshot.sharedState,
    assertEqual: assert.deepEqual,
  });
  assert.deepEqual(observations.inline.events, observations.deferred.events);
  assert.equal(observations.deferred.snapshot.sharedState.answer, true);
  const { memorySink } = esm ? await import('foottrace/write') : require('foottrace/write');
  const sink = memorySink();
  const subject = new FlowChartExecutor(
    flowChart(
      'Save',
      (s) => {
        s.value = 3;
      },
      'save',
    ).build(),
    { sink },
  );
  await subject.run();
  const live = subject.getSnapshot();
  const options = {
    live,
    rootId: live.logAddress.logRunId,
    entries: JSON.parse(JSON.stringify(sink.entries)),
    queries: [
      { kind: 'value', key: 'value', name: 'written' },
      { kind: 'state', name: 'end' },
    ],
    assertEqual: assert.deepEqual,
  };
  const saved = await kit.savedReadback(options);
  assert.equal(saved.status, 'checked');
  assert.deepEqual(
    saved.rows.map((row) => row.name),
    ['written', 'end'],
  );
  const missing = await kit.savedReadback({ ...options, entries: [] });
  assert.equal(missing.reason, 'stored-root-missing');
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
      delivered: observations.deferred.events.length,
      saved: saved.rows.length,
      missing: missing.reason,
      zeroBudgetResumes: resumes,
      getters,
      originalError: true,
    }),
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
