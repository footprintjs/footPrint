import { expect, it, vi } from 'vitest';

import { decide, decideFromFacts, ref, select } from '../../index.ts';
import { decideAttempt } from '../attempt/decision.ts';
import { registerScopeRuntime } from '../scope/runtime.ts';
import { evaluateFilter } from './evaluator.ts';

const bad = { when: { attempt: { gt: 1, gle: 'do-not-copy' } }, then: 'retry' };
const good = { when: { attempt: { gt: 1 } }, then: 'stop', label: 'exhausted' };
const rules = [bad, good];
const read = () => 2;
const failure = { matched: false, conditions: [], matchError: 'unknown filter operator' };

it('drops every comparison in a malformed rule, including a valid earlier comparison', () => {
  const serve = vi.fn((key, threshold) => ({ threshold }));
  expect(evaluateFilter(read, () => false, bad.when, serve)).toEqual(failure);
  expect(serve).not.toHaveBeenCalledWith('attempt', 'do-not-copy');
});

it('continues after a malformed rule across both scope doors, retries and plain facts', () => {
  const scope = registerScopeRuntime({}, { target: { getValue: read }, handlesAssignments: true });
  const first = decide(scope, rules, 'unknown');
  const many = select(scope, rules);
  const attempt = decideAttempt(rules, read);
  const facts = decideFromFacts(rules, { attempt: 2 }, 'unknown');
  expect(first.branch).toBe('stop');
  expect(many.branches).toEqual(['stop']);
  expect(attempt.next).toBe('stop');
  expect(facts.branch).toBe('stop');
  for (const result of [first, many, attempt, facts]) {
    const [invalid, valid] = result.evidence.rules;
    expect(invalid).toMatchObject(result === facts ? { ...failure, matchError: '[REDACTED]' } : failure);
    expect(valid.conditions).toMatchObject([{ op: 'gt', result: true }]);
    expect(JSON.stringify(result)).not.toContain('do-not-copy');
  }
});

it('refuses key references outside derive, even where a filter would test object identity', () => {
  const token = ref('limit');
  const result = evaluateFilter(
    () => token,
    () => false,
    { attempt: { eq: token } },
  );
  expect(result).toEqual({ matched: false, conditions: [], matchError: 'ref() requires derive()' });
});
