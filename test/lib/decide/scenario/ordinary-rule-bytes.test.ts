import { afterEach, expect, it, vi } from 'vitest';

import { decide, flowChart, FlowChartExecutor, select, stringifySnapshot } from '../../../../src/index.js';
import { _resetRunIdStateForTesting } from '../../../../src/lib/runner/runId.js';
import { controlDepRecorder } from '../../../../src/trace.js';

// Recorded before derive() existed, at 07083d7f18d280bd2892296b6083db3eba33a15f.
// Fix the clock and run ID at the source. Compare every byte, including key order.
const baseline = {
  full: '1acb6d9d5b40f167a9a08abca89f8faf2e0a31d304fca2e88454b9c77c0c49e3',
  delta: '6e0d8e68821cd6e2775f2aa085bb1c9375d21f6db7493f223a94bcab3d8896a8',
};

afterEach(() => {
  vi.restoreAllMocks();
  _resetRunIdStateForTesting();
});

it.each(['full', 'delta'] as const)(
  'preserves ordinary %s decisions, selections, commits and narrative',
  async (commitValues) => {
    vi.spyOn(Date, 'now').mockReturnValue(1000);
    _resetRunIdStateForTesting();
    const chart = flowChart<{ wait: number; late: boolean }>(
      'Wait',
      (s) => {
        s.wait = 805;
      },
      'measure',
    )
      .addDeciderFunction(
        'Check',
        (s) =>
          decide(
            s,
            [
              { when: { wait: { lt: 750 } }, then: 'early' },
              { when: { wait: { gte: 750 } }, then: 'late' },
            ],
            'early',
          ),
        'check',
      )
      .addFunctionBranch('early', 'Continue', (s) => {
        s.late = false;
      })
      .addFunctionBranch('late', 'Pause', (s) => {
        s.late = true;
      })
      .end()
      .addSelectorFunction(
        'Notify',
        (s) =>
          select(s, [
            { when: { late: { eq: true } }, then: 'review' },
            { when: { wait: { gt: 900 } }, then: 'escalate' },
          ]),
        'notify',
      )
      .addFunctionBranch('review', 'Review', () => {})
      .addFunctionBranch('escalate', 'Escalate', () => {})
      .end()
      .build();
    const run = new FlowChartExecutor(chart, { commitValues, writeProvenance: 'reads-prefix' });
    run.enableNarrative();
    run.attachCombinedRecorder(controlDepRecorder());
    await run.run();
    const saved = run.getSnapshot();
    const narrative = run.getNarrativeEntries();
    expect(saved.sharedState.late).toBe(true);
    expect(narrative.some((row) => row.type === 'selector')).toBe(true);
    const bytes = stringifySnapshot({ saved, narrative });
    expect(bytes).toContain('"op":"gte"');
    expect(bytes).toContain('"op":"eq"');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(bytes));
    const hex = Array.from(new Uint8Array(digest), (octet) => octet.toString(16).padStart(2, '0')).join('');
    expect(hex).toBe(baseline[commitValues]);
  },
);
