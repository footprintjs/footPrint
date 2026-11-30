'use strict';

const assert = require('node:assert/strict');

async function main() {
  const esm = process.argv[2] === 'esm';
  const { createRunLifecycle, FlowChartExecutor, flowChart } = esm
    ? await import('footprintjs')
    : require('footprintjs');
  const {
    createChildContinuationWithTerminalDisposition,
    createNativeInlineRecipientOwner,
    declareTerminalDisposition,
  } = esm ? await import('footprintjs/child-continuation') : require('footprintjs/child-continuation');
  const owner = createNativeInlineRecipientOwner();
  const initialConsoleError = console.error;
  const outcomes = [];
  let configuredProtectedRefused = false;

  async function check(mode) {
    const protectedRun = mode.startsWith('protected');
    const restored = mode.endsWith('restore');
    const failure = new Error('SYNTHETIC-LOGGER-' + mode);
    let bodies = 0;
    let ordinaryLoggerCalls = 0;
    const fail = (scope) => {
      assert.equal(owner.covers(scope), protectedRun);
      bodies++;
      throw failure;
    };

    const builder = restored
      ? flowChart('seed', () => undefined, 'seed').addPausableFunction(
          'approve',
          { execute: () => ({ question: 'Approve?' }), resume: fail },
          'approve',
        )
      : flowChart('provider', fail, 'provider');
    if (mode === 'ordinary-configured') {
      const discard = () => undefined;
      builder.setLogger({
        info: discard,
        log: discard,
        debug: discard,
        warn: discard,
        error(message, details) {
          ordinaryLoggerCalls++;
          assert.equal(details.error, failure);
          console.error('Configured ordinary logger', message, details);
        },
      });
    }
    const chart = builder.build();
    const sameError = (caught) => caught === failure;

    if (!protectedRun) {
      await assert.rejects(new FlowChartExecutor(chart).run(), sameError);
      if (mode === 'ordinary-configured') {
        const configured = createRunLifecycle(chart, { runnerId: 'configured-protected-refusal' });
        await assert.rejects(
          configured.withRun((run) => run.execute({ kind: 'run' }, owner.rootSetup(run, {}, chart))),
          /Native inline recipients unavailable/,
        );
        configuredProtectedRefused = true;
      }
    } else if (mode.includes('-root-')) {
      const lifecycle = createRunLifecycle(chart, { runnerId: mode });
      const runNative = (entry) => lifecycle.withRun((run) => run.execute(entry, owner.rootSetup(run, {}, chart)));
      if (restored) {
        await runNative({ kind: 'run' });
        const checkpoint = JSON.parse(JSON.stringify(lifecycle.continuation().checkpoint()));
        await assert.rejects(runNative({ kind: 'resume', mode: 'fresh', checkpoint, input: true }), sameError);
      } else {
        await assert.rejects(runNative({ kind: 'run' }), sameError);
      }
    } else {
      const occurrence = { occurrence: 'native/logger-leaf', implementation: 'logger-fixture' };
      const terminal = declareTerminalDisposition(['approved']);
      const registration = terminal.register(chart, chart.root.next ?? chart.root);
      const claim = (initial, selection) => {
        const executor = new FlowChartExecutor(chart);
        const recipients = owner.childSetup(executor, { ...occurrence, ...selection }, {}, chart);
        return createChildContinuationWithTerminalDisposition(
          occurrence,
          () => executor,
          initial,
          registration,
          recipients,
        );
      };
      const initial = claim({ kind: 'new' }, { kind: 'start' });
      if (restored) {
        const first = await initial.advanceWithAdmission({ kind: 'start' }, () => true);
        assert.equal(first.kind, 'waiting');
        const { saved, gate } = JSON.parse(JSON.stringify(first));
        const resumed = claim({ kind: 'restore', saved }, { kind: 'answer', gate });
        await assert.rejects(
          resumed.advanceWithAdmission({ kind: 'answer', gate, answer: true }, () => true),
          sameError,
        );
        assert.equal(resumed.takeTerminalDisposition(), undefined);
      } else {
        await assert.rejects(
          initial.advanceWithAdmission({ kind: 'start' }, () => true),
          sameError,
        );
        assert.equal(initial.takeTerminalDisposition(), undefined);
      }
    }

    assert.equal(bodies, 1);
    assert.equal(ordinaryLoggerCalls, mode === 'ordinary-configured' ? 1 : 0);
    assert.equal(console.error, initialConsoleError);
    outcomes.push({ mode, bodies, ordinaryLoggerCalls, exactRejection: true });
  }

  for (const mode of [
    'protected-root-issue',
    'protected-root-restore',
    'protected-child-issue',
    'protected-child-restore',
    'ordinary-default',
    'ordinary-configured',
  ])
    await check(mode);
  console.log(JSON.stringify({ outcomes, configuredProtectedRefused }));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
