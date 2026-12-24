/**
 * decide/decide -- Core decide() and select() helper functions.
 *
 * decide() evaluates rules in order (first-match) and returns a DecisionResult.
 * select() evaluates ALL rules and returns a SelectionResult with all matches.
 *
 * Each rule's `when` can be:
 * - A function: (s) => s.creditScore > 700  (auto-captures reads via temp recorder)
 * - A filter:   { creditScore: { gt: 700 } } (captures reads + operators + thresholds)
 */

import { isDevMode } from '../devMode.js';
import { evaluateFilter } from '../filter/evaluator.js';
import { filterRow, firstMatch, functionRow, normalizeDefaultBranch } from '../filter/firstMatch.js';
import type { EvidenceRule } from '../memory/redaction.js';
import { isRefusal } from '../pause/refusedQuestion.js';
import { valueBehind } from '../reactive/handles.js';
import { requireDecisionScopeRuntime } from '../scope/runtime.js';
import type { ScopeRecorder } from '../scope/types.js';
import { EvidenceCollector } from './evidence.js';
import { pathKeyMessage, watchPathKeys } from './pathKeyNotice.js';
import type {
  DecideRule,
  DecisionResult,
  DefaultBranch,
  FilterCondition,
  RuleEvidence,
  SelectionEvidence,
  SelectionResult,
  WhereFilter,
} from './types.js';
import { DECISION_RESULT } from './types.js';

// -- Scope accessor helpers --------------------------------------------------

/** What one decide()/select() asks of its scope, read once per call. */
interface ScopeAccessors {
  readonly attachFn?: (r: ScopeRecorder) => void;
  readonly detachFn?: (id: string) => void;
  readonly valueFn: (key: string) => unknown;
  readonly redactedFn: (key: string) => boolean;
  /** Absent: `evaluateFilter`'s default, the value itself, or a hole when its key is masked. */
  readonly serveThreshold?: EvidenceRule['serveThreshold'];
  readonly servedMatchError: (text: string) => string;
  /** Once-per-run memory for a dev-mode warning (`ScopeFacade · noticeOnceThisRun`). Absent: such a warning is not raised. */
  readonly noticeOnce?: (notice: string) => boolean;
}

function scopeAccessors(scope: unknown): ScopeAccessors {
  const { target } = requireDecisionScopeRuntime(scope);
  // The run's rule, as answers passed in as data. A custom port without it names only its marked keys.
  const rule = target.decisionEvidenceRule?.(valueBehind);
  const keys = rule ? undefined : target.getRedactedKeys?.();
  return {
    attachFn: target.attachScopeRecorder?.bind(target),
    detachFn: target.detachScopeRecorder?.bind(target),
    valueFn: target.getValue?.bind(target) ?? (() => undefined),
    redactedFn: rule?.masksActual ?? ((key: string) => keys?.has(key) ?? false),
    serveThreshold: rule?.serveThreshold,
    servedMatchError: rule?.servedMatchError ?? ((text: string) => text),
    noticeOnce: target.noticeOnceThisRun?.bind(target),
  };
}

/** A rule's thrown value as evidence quotes it: asked after the rule ran, because its own reads count. */
function matchErrorOf(e: unknown, accessors: ScopeAccessors): string {
  return accessors.servedMatchError(e instanceof Error ? e.message : String(e));
}

// -- dev mode: a rule key that is a path and names nothing --------------------

/**
 * The filter's value reader, watched for a dotted key that names nothing (`pathKeyNotice.ts`), once per key per
 * run. Outside dev mode, or on a port with no once-per-run memory, it is `valueFn` itself: nothing is wrapped.
 */
function withPathKeyNotice<S extends object>(
  valueFn: ScopeAccessors['valueFn'],
  rule: DecideRule<S>,
  index: number,
  accessors: ScopeAccessors,
): ScopeAccessors['valueFn'] {
  const { noticeOnce } = accessors;
  if (!noticeOnce || !isDevMode()) return valueFn;
  return watchPathKeys(valueFn, (key) => {
    if (!noticeOnce(`path-key:${key}`)) return;
    // eslint-disable-next-line no-console
    console.warn(pathKeyMessage(key, index, rule.label));
  });
}

// -- evaluate a single rule --------------------------------------------------

function evaluateRule<S extends object>(
  scope: S,
  rule: DecideRule<S>,
  index: number,
  accessors: ScopeAccessors,
): RuleEvidence {
  const { attachFn, detachFn, valueFn, redactedFn, serveThreshold } = accessors;
  if (typeof rule.when === 'function') {
    // FUNCTION PATH: temp recorder captures reads (lazy — skip if no recorder support)
    const hasRecorderSupport = Boolean(attachFn);
    const collector = hasRecorderSupport ? new EvidenceCollector() : undefined;
    if (collector && attachFn) attachFn(collector);

    let returned: unknown;
    let matchError: string | undefined;
    try {
      returned = rule.when(scope);
    } catch (e) {
      if (isRefusal(e)) throw e;
      returned = false;
      // Capture the error for debugging — surface it in evidence instead of swallowing silently
      matchError = matchErrorOf(e, accessors);
      if (isDevMode()) {
        const label = rule.label ? ` ('${rule.label}')` : '';
        // eslint-disable-next-line no-console
        console.warn(`[footprint] decide() rule ${index}${label} threw during evaluation: ${matchError}`);
      }
    } finally {
      if (collector && detachFn) detachFn(collector.id);
    }

    // The one row assembler (`filter/firstMatch.ts`): `matched` is the return's truthiness, never the return itself.
    // Partial reads: if rule threw after some getValue() calls, collector holds reads up to the throw point
    return functionRow(rule, index, returned, collector?.getInputs() ?? [], matchError);
  } else {
    // FILTER PATH: reads values directly via callbacks (no recorder); exceptions treated as non-match
    let filterMatched = false;
    let filterConditions: FilterCondition[] = [];
    let matchError: string | undefined;
    try {
      const result = evaluateFilter(
        withPathKeyNotice(valueFn, rule, index, accessors),
        redactedFn,
        rule.when as WhereFilter<S>,
        serveThreshold,
      );
      filterMatched = result.matched;
      filterConditions = result.conditions;
      if (result.matchError) matchError = accessors.servedMatchError(result.matchError);
    } catch (e) {
      filterMatched = false;
      filterConditions = [];
      // Capture the error for debugging — surface it in evidence instead of swallowing silently
      matchError = matchErrorOf(e, accessors);
      if (isDevMode()) {
        const label = rule.label ? ` ('${rule.label}')` : '';
        // eslint-disable-next-line no-console
        console.warn(`[footprint] decide() filter rule ${index}${label} threw during evaluation: ${matchError}`);
      }
    }

    return filterRow(rule, index, filterMatched, filterConditions, matchError);
  }
}

// -- decide() ----------------------------------------------------------------

/**
 * Asks the rules from top to bottom. The first one that matches picks the way.
 *
 * Evaluates rules in order (first-match). Returns a branded DecisionResult.
 *
 * @param scope - The scope of the step.
 * @param rules - Array of DecideRule (function or filter when clauses)
 * @param defaultBranch - The branch to take when no rule matches. Either the branch id (`'rejected'`) or the id plus
 *   what falling back to it MEANS (`{ branch: 'rejected', label: 'No rule fired' }`). The label lands on `evidence.defaultLabel` — the default is chosen by no rule, so it is the one
 *   branch that `rules[].label` can never describe.
 *
 * **Error behavior:** If a `when` function throws during evaluation, the rule is
 * treated as non-matching (`matched: false`) and the error message is captured in
 * `matchError` on that rule's `RuleEvidence` entry. Execution continues with
 * subsequent rules; errors do not propagate to the caller. One does: `refuseAnswer`
 * called with something that is not the scope of a step.
 *
 * **Under a redaction policy** the evidence is served where it is built, so one form reaches every
 * observer and the returned result: a threshold is a detached copy read once, or a hole
 * (`thresholdRedacted`), and `matchError` may be masked. The rules still evaluate on the real values. A
 * rule's `label`, its `then`, the default's id and the default's label are author text and the evidence keeps
 * them as written: do not build one from a selected value.
 *
 * **Empty-filter behavior (anti-vacuous-truth):** a filter rule whose `when` is
 * `{}` (no evaluable conditions) NEVER matches. This deliberately inverts the
 * Prisma/SQL `where: {}` intuition ("match everything") — a rule that asserts
 * nothing must not win a branch on vacuous truth. Use `defaultBranch` for the
 * catch-all instead. Unknown filter operators also never match (dev mode warns).
 */
export function decide<S extends object>(
  scope: S,
  rules: DecideRule<S>[],
  defaultBranch: DefaultBranch,
): DecisionResult {
  const accessors = scopeAccessors(scope);
  // The one first-match law (`filter/firstMatch.ts`), each rule evaluated over this stage's scope.
  const { branch, evidence } = firstMatch(
    rules,
    (rule, index) => evaluateRule(scope, rule, index, accessors),
    normalizeDefaultBranch(defaultBranch),
  );
  return { branch, [DECISION_RESULT]: true, evidence };
}

// -- select() ----------------------------------------------------------------

/**
 * Asks every rule. Each one that matches picks its way.
 *
 * Evaluates ALL rules (not first-match). Returns a branded SelectionResult.
 *
 * @param scope - The scope of the step.
 * @param rules - Array of DecideRule (function or filter when clauses)
 *
 * **Error behavior:** If a `when` function throws during evaluation, the rule is
 * treated as non-matching (`matched: false`) and the error message is captured in
 * `matchError` on that rule's `RuleEvidence` entry. Evaluation continues with
 * remaining rules; errors do not propagate to the caller. One does: `refuseAnswer`
 * called with something that is not the scope of a step.
 *
 * **Empty-filter behavior (anti-vacuous-truth):** a filter rule whose `when` is
 * `{}` (no evaluable conditions) NEVER matches — same rule as `decide()`; an
 * always-selected branch must be expressed explicitly, not via an empty filter.
 * Unknown filter operators also never match (dev mode warns).
 */
export function select<S extends object>(scope: S, rules: DecideRule<S>[]): SelectionResult {
  const accessors = scopeAccessors(scope);

  const evaluatedRules: RuleEvidence[] = [];
  const selectedBranches: string[] = [];

  for (const [index, rule] of rules.entries()) {
    const ruleEvidence = evaluateRule(scope, rule, index, accessors);
    evaluatedRules.push(ruleEvidence);

    if (ruleEvidence.matched) {
      selectedBranches.push(rule.then);
    }
  }

  const evidence: SelectionEvidence = {
    rules: evaluatedRules,
    selected: selectedBranches,
  };
  return { branches: selectedBranches, [DECISION_RESULT]: true, evidence };
}
