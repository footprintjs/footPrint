/** Exercise the physical peer and the writer from a public import in each module system. */
const assert = require('node:assert/strict');

(async () => {
  const format = process.argv[2];
  const load = (name) => (format === 'esm' ? import(name) : require(name));
  const { flowChart, FlowChartExecutor, decide } = await load('footprintjs');
  const { controlDepRecorder } = await load('footprintjs/trace');
  const { skippedWriterCaptureOptions } = await load('footprintjs/skipped-writers');
  const { readRunEvidence, readStoredRecord } = await load('foottrace');
  const { memorySink } = await load('foottrace/write');
  const cases = [];
  for (const commitValues of ['full', 'delta']) {
    for (const passes of [0, 1, 3]) {
      const chart = flowChart(
        'Seed',
        (s) => {
          s.left = passes;
        },
        'seed',
      )
        .addFunction(
          'Work',
          (s) => {
            s.done = (s.done ?? 0) + 1;
          },
          'work',
        )
        .addDeciderFunction(
          'More',
          (s) =>
            decide(s, [{ when: { left: { gt: 0 } }, then: 'again', label: 'Continue' }], {
              branch: 'leave',
              label: 'Finish',
            }),
          'more',
        )
        .addFunctionBranch(
          'again',
          'Again',
          (s) => {
            s.left -= 1;
          },
          'again',
          { loopTo: 'work' },
        )
        .addFunctionBranch('leave', 'Leave', () => {}, 'leave')
        .end()
        .addFunction(
          'After',
          (s) => {
            s.answer = s.done;
          },
          'after',
        )
        .build();
      const sink = memorySink();
      const ctrl = controlDepRecorder();
      const executor = new FlowChartExecutor(chart, await skippedWriterCaptureOptions({ sink, commitValues }));
      const ids = [];
      executor.attachFlowRecorder(ctrl);
      executor.attachFlowRecorder({
        id: 'observed',
        onStageExecuted: (event) => ids.push(event.traversalContext.runtimeStageId),
      });
      await executor.run();
      const snapshot = executor.getSnapshot();
      const stored = readStoredRecord(JSON.parse(JSON.stringify(sink.entries)));
      const evidence = readRunEvidence(stored, snapshot.logAddress.logRunId);
      assert.deepEqual(stored.unread, []);
      assert.deepEqual(evidence.unread, []);
      assert.equal(snapshot.sharedState.answer, passes + 1);
      assert.equal(ids.length, 5 + passes * 3);
      const decisions = ids.filter((id) => id.startsWith('more#'));
      assert.equal(decisions.length, passes + 1);
      for (const id of ids) {
        const live = ctrl.lookup(id);
        const saved = evidence.control(id);
        assert.equal(saved.status, 'collected');
        assert.deepEqual(saved.gaps, []);
        assert.equal(saved.decider, live?.deciderId);
        // This opt-in writer records the dispatched choice, without rule text.
        assert.equal(saved.label, undefined);
      }
      const work = ids.filter((id) => id.startsWith('work#'));
      assert.deepEqual(
        work.map((id) => ctrl.lookup(id)?.deciderId),
        [undefined, ...decisions.slice(0, -1)],
      );
      assert.deepEqual(
        work.slice(1).map((id) => ctrl.lookup(id)?.label),
        Array(passes).fill('Continue'),
      );
      const exit = ids.at(-2);
      assert.match(exit, /^leave#/);
      assert.equal(ctrl.lookup(exit)?.deciderId, decisions.at(-1));
      const after = ids.at(-1);
      assert.match(after, /^after#/);
      assert.equal(ctrl.lookup(after), undefined);
      cases.push({
        commitValues,
        passes,
        visits: ids.length,
        reentries: work.slice(1).map((id) => evidence.control(id).decider),
        exit: evidence.control(exit).decider,
        after: evidence.control(after).decider ?? null,
      });
    }
  }
  console.log(JSON.stringify({ format, cases }));
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
