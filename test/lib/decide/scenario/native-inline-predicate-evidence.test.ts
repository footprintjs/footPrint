import { describe, expect, it, vi } from 'vitest';

import { ScopeFacade } from '../../../../src/advanced.js';
import { createNativeInlineRecipientOwner } from '../../../../src/child-continuation.js';
import { createRunLifecycle, decide, flowChart, FlowChartExecutor, select } from '../../../../src/index.js';
import type { DecideRule, RuleEvidence } from '../../../../src/lib/decide/types.js';
import type { TypedScope } from '../../../../src/lib/reactive/types.js';

interface State {
  score: number;
  privateFact: string;
  outside: boolean;
}

const scoreInput = { key: 'score', valueSummary: '7', redacted: false };
const maskedInput = { key: 'privateFact', valueSummary: '[REDACTED]', redacted: true };

async function run(kind: 'decide' | 'select', protectedRun: boolean, useFunctions: boolean) {
  const owner = createNativeInlineRecipientOwner();
  const foreign = { id: 'foreign', onRead: vi.fn() };
  const branches: string[] = [];
  const reads: string[] = [];
  const observer = {
    id: 'enrolled',
    onRead(event: { key?: string }) {
      if (event.key) reads.push(event.key);
    },
  };
  let evidence: RuleEvidence[] | undefined;
  let nestedEvidence: RuleEvidence[] | undefined;
  const rules: DecideRule<TypedScope<State>>[] = useFunctions
    ? [
        { when: { score: { gt: 8 } }, then: 'fallback' },
        {
          when: (scope) => {
            Reflect.get(scope, 'privateFact');
            throw new Error('predicate failed');
          },
          then: 'fallback',
        },
        {
          when: (scope) => {
            const nested = decide(scope, [{ when: (inner) => inner.score === 7, then: 'yes' }], 'no');
            nestedEvidence = nested.evidence.rules;
            return nested.branch === 'yes';
          },
          then: 'chosen',
        },
      ]
    : [{ when: { score: { gt: 5 } }, then: 'chosen' }];
  function evaluate<Result extends { evidence: { rules: RuleEvidence[] } }>(
    scope: TypedScope<State>,
    evaluateRules: () => Result,
  ): Result {
    expect(owner.covers(scope)).toBe(protectedRun);
    if (protectedRun) {
      expect(() => scope.$attachScopeRecorder(foreign)).toThrow('Native inline recipients unavailable');
      expect(() => scope.$detachScopeRecorder(observer.id)).toThrow('Native inline recipients unavailable');
    }
    const result = evaluateRules();
    evidence = result.evidence.rules;
    // A leaked collector would mutate the evidence above after the predicate returned or threw.
    Reflect.get(scope, 'outside');
    return result;
  }

  const seed = flowChart<State>(
    'seed',
    (scope) => {
      scope.score = 7;
      scope.$setValue('privateFact', 'synthetic-private', true);
      scope.outside = true;
    },
    'seed',
  );
  const router =
    kind === 'select'
      ? seed.addSelectorFunction('route', (scope) => evaluate(scope, () => select(scope, rules)), 'route')
      : seed
          .addDeciderFunction('route', (scope) => evaluate(scope, () => decide(scope, rules, 'fallback')), 'route')
          .setDefault('fallback');
  const chart = router
    .addFunctionBranch('chosen', 'chosen', () => {
      branches.push('chosen');
    })
    .addFunctionBranch('fallback', 'fallback', () => {
      branches.push('fallback');
    })
    .end()
    .build();

  if (protectedRun) {
    const lifecycle = createRunLifecycle(chart, { runnerId: 'predicate-evidence' });
    await lifecycle.withRun((run) =>
      run.execute({ kind: 'run' }, owner.rootSetup(run, { attachments: [{ recorder: observer }] }, chart)),
    );
  } else {
    const executor = new FlowChartExecutor(chart);
    executor.attachCombinedRecorder(observer);
    await executor.run();
  }
  expect(foreign.onRead).not.toHaveBeenCalled();
  return { evidence, nestedEvidence, branches, reads };
}

describe.each(['decide', 'select'] as const)('sealed %s', (kind) => {
  it('preserves branch choice, served reads and cleanup after an exception', async () => {
    const ordinary = await run(kind, false, true);
    expect(ordinary.branches).toEqual(['chosen']);
    expect(ordinary.evidence?.map(({ matched }) => matched)).toEqual([false, false, true]);
    expect(ordinary.evidence?.[1]).toMatchObject({ matchError: '[REDACTED]', inputs: [maskedInput] });
    expect(ordinary.evidence?.[2]).toMatchObject({ inputs: [scoreInput] });
    expect(ordinary.nestedEvidence?.[0]).toMatchObject({ inputs: [scoreInput] });
    expect(ordinary.reads).toEqual(['score', 'privateFact', 'score', 'outside']);
    expect(await run(kind, true, true)).toEqual(ordinary);
  });

  it('keeps the filter-only result and evidence unchanged', async () => {
    const ordinary = await run(kind, false, false);
    expect(ordinary.branches).toEqual(['chosen']);
    expect(ordinary.evidence?.[0]).toMatchObject({
      matched: true,
      conditions: [{ key: 'score', threshold: 5, actualSummary: '7' }],
    });
    expect(await run(kind, true, false)).toEqual(ordinary);
  });
});

it('uses the registered target when entry wraps a sealed facade in its assignment guard', async () => {
  const owner = createNativeInlineRecipientOwner();
  const foreign = { id: 'foreign', onRead: vi.fn() };
  const chart = flowChart<string, ScopeFacade>(
    'route',
    (scope) => {
      expect(owner.covers(scope)).toBe(true);
      expect(() => scope.attachScopeRecorder(foreign)).toThrow('Native inline recipients unavailable');
      expect(() => scope.detachScopeRecorder(foreign.id)).toThrow('Native inline recipients unavailable');
      scope.setValue('score', 7);
      const result = decide(scope, [{ when: (reader) => reader.getValue('score') === 7, then: 'chosen' }], 'fallback');
      expect(result.evidence.rules[0]).toMatchObject({ inputs: [scoreInput] });
      return result.branch;
    },
    'route',
  )
    .setScopeFactory((...args) => new ScopeFacade(...args))
    .build();
  const lifecycle = createRunLifecycle(chart, { runnerId: 'raw-predicate-evidence' });
  const branch = await lifecycle.withRun((run) => run.execute({ kind: 'run' }, owner.rootSetup(run, {}, chart)));
  expect(branch).toBe('chosen');
  expect(foreign.onRead).not.toHaveBeenCalled();
});
