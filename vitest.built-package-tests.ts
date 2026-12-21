/**
 * Tests that run a BUILT package (`dist/`) — the examples import `footprintjs`, which
 * resolves through `package.json#main`. They run only from `npm run test:examples`
 * (vitest.examples.config.ts), which builds first, so a plain `npm test` on a fresh
 * checkout needs no `dist/` and no test ever rebuilds (deletes) `dist/` mid-suite.
 */
export const BUILT_PACKAGE_TESTS = [
  'scripts/publish-release/profile.test.ts',
  'test/architecture/ai-instructions-snippets.test.ts',
  'test/architecture/door-sizes.test.ts',
  'test/architecture/package-weight.test.ts',
  'test/architecture/child-continuation-package.test.ts',
  'test/architecture/testing-package.test.ts',
  'test/architecture/read-authority-package.test.ts',
  'test/architecture/subflow-capture-package.test.ts',
  'test/lib/runner/component-observations-example.test.ts',
  'test/lib/runner/finish-inside-body-example.test.ts',
  'test/lib/runner/read-sources-example.test.ts',
  'test/lib/runner/source-ownership-example.test.ts',
  'test/lib/engine/scenario/terminal-failure-example.test.ts',
  'test/lib/engine/scenario/attention-example.test.ts',
  'test/lib/engine/scenario/fork-example.test.ts',
  'test/lib/detach/examples-integration.test.ts',
  'test/lib/attempt/integration/traceparent-example.test.ts',
  'test/lib/budget/integration/time-budget-example.test.ts',
  'test/lib/attempt/integration/attempts-inside-a-stage-example.test.ts',
  'test/lib/sinks/integration/crash-safe-record-example.test.ts',
  'test/lib/attempt/integration/side-effects-example.test.ts',
  'test/lib/attempt/integration/explicit-loop-example.test.ts',
  'test/lib/attempt/integration/backoff-helpers-example.test.ts',
  'test/lib/recorder/attempts/attempt-metrics-example.test.ts',
  'test/lib/decide/integration/decision-evidence-example.test.ts',
  'test/lib/decide/integration/decide-from-facts-example.test.ts',
];

/**
 * Runs every example in its own child process, several at a time. It has its own run
 * (`npm run test:every-example`, vitest.every-example.config.ts) so that load never shares
 * a worker pool with the timed tests above. It needs `dist/` too, and never builds it.
 */
export const EVERY_EXAMPLE_TEST = 'test/examples/run-every-example.test.ts';
