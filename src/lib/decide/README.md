# decide/ -- Decision Reasoning Capture

Auto-captures evidence from decider/selector functions. Two `when` formats:

- **Function**: `(s) => s.creditScore > 700` — auto-captures which keys were read via temp recorder
- **Filter**: `{ creditScore: { gt: 700 } }` — captures keys + operators + thresholds (Prisma syntax)

## Usage

```typescript
import { flowChart, decide, select } from 'footprintjs';

// Decider (first-match): the helper runs inside a registered stage scope.
const lending = flowChart<{ creditScore: number; dti: number }>('Intake', (scope) => {
  scope.creditScore = 750;
  scope.dti = 0.35;
}, 'intake')
  .addDeciderFunction('Risk', (scope) => decide(scope, [
    { when: { creditScore: { gt: 700 }, dti: { lt: 0.43 } }, then: 'approved', label: 'Good credit' },
    { when: (s) => s.creditScore > 600, then: 'manual-review', label: 'Marginal credit' },
  ], 'rejected'), 'risk')
  .addFunctionBranch('approved', 'Approve', () => {})
  .addFunctionBranch('manual-review', 'Review', () => {})
  .addFunctionBranch('rejected', 'Reject', () => {})
  .end()
  .build();

// Selector (all-match)
const screening = flowChart<{ glucose: number; bmi: number }>('Intake', (scope) => {
  scope.glucose = 120;
  scope.bmi = 31;
}, 'intake')
  .addSelectorFunction('Screen', (scope) => select(scope, [
    { when: (s) => s.glucose > 100, then: 'diabetes', label: 'Elevated glucose' },
    { when: { bmi: { gt: 30 } }, then: 'obesity', label: 'High BMI' },
  ]), 'screen')
  .addFunctionBranch('diabetes', 'Diabetes screening', () => {})
  .addFunctionBranch('obesity', 'BMI assessment', () => {})
  .end()
  .build();
```

## A rule key is a name, not a path

A filter rule's key is a **top-level state name**: `{ creditScore: { gt: 700 } }` reads `creditScore`. A key with a dot is not followed as a path. After a fork this bites: the children write under `runs/<child id>/` so siblings cannot overwrite each other, so `{ 'runs.look-tag.tagExists': { eq: true } }` reads a key the state does not hold, never matches, and the decision falls to the default.

In dev mode (`enableDevMode()`), `decide()` and `select()` say so, once per key per run: the rule key contains a `.` and the state holds no key of exactly that name (a key someone really named `a.b` is a key, and is not reported). Nothing is said in production and nothing about the decision, its evidence, the story or the record changes. The warning is made in `pathKeyNotice.ts`, around the ONE read `evaluateFilter` already makes per condition, and not in `filter/evaluator.ts`, whose rule is shared with the attempt rule table, whose rows are not state keys. Its once-per-run memory is `scope/runNotices.ts`, asked through `ScopeRuntimeTarget · noticeOnceThisRun`; a custom port without it raises no such warning.

A typed state (`flowChart<MyState>`) already refuses a rule key that is not one of its fields, at compile time. The fault lives in untyped charts and in rules built from data.

To read what a fork wrote, lift the values to top-level names in a small stage after the fork (the evidence keeps one row per condition), or use a function rule that reads the path (it matches, but records no operator or threshold). Guide: [docs/guides/patterns.md](../../../docs/guides/patterns.md), "Deciding on what a fork wrote". Example: [examples/build-time-features/decide-select/07-after-a-fork.ts](../../../examples/build-time-features/decide-select/07-after-a-fork.ts).

## Naming the default branch

Every branch is named by the rule that chose it — the rule's `label` travels out
on `evidence.rules[].label`. The default branch is chosen by **no rule**: it
fires precisely when every rule failed, so no rule exists to carry its name. It
is the one branch evidence cannot otherwise name, and anything generated from
evidence (narrative, audit, a published "what each verdict means" map) has a
hole exactly where the run's own outcome sits.

Pass the default as an object to close it:

```typescript
decide(
  scope,
  [
    { when: { riskScore: { gt: 80 } }, then: 'quarantined', label: 'Risk above the quarantine line' },
    { when: { riskScore: { gt: 50 } }, then: 'flagged', label: 'Risk above the review line' },
  ],
  { branch: 'protected', label: 'No rule fired — asset stays protected' },
);
//  ↑ was: 'protected'
```

The label lands on `DecisionEvidence.defaultLabel`:

```typescript
evidence.defaultLabel; // 'No rule fired — asset stays protected'
evidence.default; // 'protected'
```

- **The bare string still works, byte for byte.** `'protected'` produces exactly
  the evidence it always did — `defaultLabel` is absent, not `undefined`.
- **The label is recorded on every decision**, including runs where a rule won.
  The default's meaning belongs to the decider, not to the run; emitting it only
  on the fallthrough would make a harvested meanings map appear and disappear
  with the data.
- **Narrative** prints it the way a matched rule's label is printed:
  `[Condition]: No rules matched, fell back to default "No rule fired — asset stays protected": Protect.`

Example: [examples/build-time-features/decide-select/05-default-label.ts](../../../examples/build-time-features/decide-select/05-default-label.ts)

### An id that names no branch

A `then` or a default that names none of the decider's branches still runs the branch given to `setDefault()`. The rule did not choose that branch, and nothing says it did:

- `onDecision` carries `fellBack: true` and `returned`, the id that names nothing. `evidence.chosen` is that same id; `chosen` is the branch that ran.
- The narrative reads `… and chose "aprove", which names no branch, so the chart's default path ran: Reject loan.`
- `controlDepRecorder()` keeps no `ruleLabel` for it, and the control edge reads `[control: default path: returned "aprove", which names no branch]`.
- Dev mode (`enableDevMode()`) warns with the id and the branches that exist, once per run for a decider and an id, also in a loop, a mounted chart or a fan-out.

`returned` is always text, and it follows the break-reason privacy rule in [the scope guide](../../../docs/guides/scope.md): `[REDACTED]` when the stage read a selected value, in the event, the sentence, the control edge, the execution tree and the warning. A plain function that relies on `setDefault()` for unmatched values gets the same, without the warning. `select()` throws on an unknown id.

## Without a stage: `decideFromFacts` and the decision record

`decide()` needs a stage's scope. A choice made elsewhere (an adapter picks a strategy, a configuration names one) uses the same law through `decideFromFacts(rules, facts, defaultBranch)`: the same rule shapes over a plain record of FLAT fact names, first match wins, the same `DecisionEvidence` shape, built by the same row assembler.

```typescript
import { decideFromFacts, decisionRecord, fixedRecord } from 'footprintjs';

const { branch, evidence } = decideFromFacts(
  [
    { when: { express: { eq: true } }, then: 'courier', label: 'Express delivery was asked for' },
    { when: { heavy: { eq: true } }, then: 'freight', label: 'Too heavy for a parcel' },
  ],
  { express: false, heavy: true },
  { branch: 'post', label: 'No rule fired' },
);
// branch === 'freight'
decisionRecord(evidence);
// { strategy: 'freight', by: 'rule', rule: 1, label: 'Too heavy for a parcel', reads: ['heavy'] }
fixedRecord('courier', undefined, 'app');
// { strategy: 'courier', by: 'fixed', reads: [], voucher: 'app' }
```

**No value is kept, ever.** A scope brings its run's redaction rule; a record brings none. So this door keeps names and operators only: every value and threshold is the placeholder (`redacted: true`, `thresholdRedacted: true`), a function rule's `matched` is `true` or `false` whatever it returned, and a thrown rule's `matchError` is the placeholder too, without turning the thrown value into text. The rules still decide on the real values. There is no option that keeps values here: a caller inside a run that wants the run's own evidence calls `decide()` with its scope. A property test pins the evidence to what `decide()` records in a run whose real redaction policy selects every key (only `matchError` differs: the run quotes a thrown text when the rule read nothing selected first).

Facts are read as own DATA properties, all of them once, up front. A fact that cannot be read as data is refused with a `TypeError` whose message names no value, rather than read as missing (which would decide a different branch than `decide()`): an own accessor property (named by its key; its getter never runs), a registered stage scope (use `decide(scope, …)`), a `Map` or a `Set`. Inherited properties are not facts. A function rule's view closes when the rule returns. Like the retry table's own evaluation, and unlike `decide()`, this door prints no dev-mode warning for a rule that threw: the row is the report. A NAME is recorded as written, so a value a rule uses as a property key (`(f) => f[f.token]`) is recorded as a fact name; no door can prevent that.

**The record is a projection, not a second structure.** `decisionRecord(evidence)` derives `{ strategy, by, rule?, label?, reads }` from the evidence alone:

- The winning rule is the last entry of `evidence.rules` when its `matched` is true. `by` is never inferred from `chosen === default`: a rule whose `then` equals the default branch is still `by: 'rule'`.
- `reads` names the facts the winning rule read. For the default, `reads` is the de-duplicated union, in first-read order, of every row's condition and input keys. A name the rows do not hold is lost, and the record says nothing more about it: a filter rule that threw records no conditions; a key the denylist refuses, or whose operators are an empty object, records no condition; a function rule's symbol-keyed reads, `decide()`'s keyless whole-state reads, and reads after a rule returned are not recorded.
- A bare string is `by: 'fixed'` with `voucher: 'app'`, built by `fixedRecord(strategy, label?, voucher?)`; it is not a rule, because an empty filter never matches. `voucher` is `'app' | 'provider'` for now.

A user may add its own fields beside the record's; it does not rename them or change what they mean. `rule`, `label` and `voucher` are absent when they do not apply. Rule tables are written over flat fact names (a key is a name, never a path), so a caller compiles its own configuration into facts first. Example: [examples/build-time-features/decide-select/08-decide-from-facts.ts](../../../examples/build-time-features/decide-select/08-decide-from-facts.ts)

## Architecture

```
decide/
  types.ts      -- DecideRule, FilterOps, WhereFilter, DefaultBranch, DecisionResult (Symbol brand)
  evidence.ts   -- EvidenceCollector (temp recorder for function path)
  decide.ts     -- decide() (first-match) + select() (all-match)
  fromFacts.ts  -- decideFromFacts(): decide()'s evaluation over a plain record; it never keeps a value
  record.ts     -- decisionRecord() (a projection of DecisionEvidence) + fixedRecord() (a choice no table made)
                   (every row of every door is built by filter/firstMatch.ts · functionRow / filterRow)
  pathKeyNotice.ts -- the dev-mode warning for a rule key that is a path and names nothing
  index.ts      -- barrel exports
```

## Design Patterns

### 1. Temporary ScopeRecorder (EvidenceCollector)

For function-based `when` clauses, evidence is captured by attaching a minimal ScopeRecorder
to the scope for the duration of the `when()` call, then immediately detaching:

```
before when(): scope.attachScopeRecorder(collector)
call when(scope) -- reads fire onRead to collector
after when(): scope.detachScopeRecorder(collector.id)   [in finally block]
```

The collector captures `ReadEvent.key`, `ReadEvent.value` (summarized via `summarizeValue()`),
and `ReadEvent.redacted` (for PII protection). No raw object references are held.

### 2. Scope Accessor Adaptation

`decide()` and `select()` get their infrastructure port from `scope/runtime.ts`,
the same registration used by the executor. They bind recorder attachment,
tracked reads and redacted-key lookup to that port without probing data fields
on TypedScope or a strict Zod proxy. Built-ins register automatically. Standalone
custom scope objects must call `registerScopeRuntime` from `footprintjs/advanced`
too; a data-only port has no tracked reads/filter values to offer.

### 3. Symbol Branding (DECISION_RESULT)

`DecisionResult` and `SelectionResult` carry a private Symbol (`DECISION_RESULT`) to
distinguish them from accidental objects with a `branch` property. DeciderHandler and
SelectorHandler check `Reflect.has(stageOutput, DECISION_RESULT)` before extracting evidence.

## Filter Operators (Prisma naming, 8 ops)

| Operator | Meaning                         | Example                            |
| -------- | ------------------------------- | ---------------------------------- |
| `eq`     | the same value                  | `{ plan: { eq: 'premium' } }`      |
| `ne`     | not the same value              | `{ status: { ne: 'banned' } }`     |
| `gt`     | greater than                    | `{ score: { gt: 700 } }`           |
| `gte`    | greater than or equal           | `{ score: { gte: 700 } }`          |
| `lt`     | less than                       | `{ dti: { lt: 0.43 } }`            |
| `lte`    | less than or equal              | `{ age: { lte: 65 } }`             |
| `in`     | the same value as one member    | `{ region: { in: ['US', 'EU'] } }` |
| `notIn`  | the same value as no member     | `{ region: { notIn: ['CN'] } }`    |

Multiple operators on the same key are ANDed: `{ score: { gt: 600, lt: 800 } }` = range check.

### Two comparison laws, no coercion

**Order** (`gt`, `gte`, `lt`, `lte`) holds only between two values of the same ordered kind: two numbers, two
bigints, two strings (text order) or two Dates (by their time). Anything else is not an order, and the condition
does not hold. So a missing value never satisfies an ordered rule:

```typescript
// scope.score is null: the bureau gave no answer.
decide(scope, [{ when: { score: { lt: 600 } }, then: 'reject', label: 'Low score' }], 'manual-review');
// → 'manual-review'. The evidence row reads: score null lt 600 ✗
```

JavaScript's own `<` counts `null` as 0 (and `''`, `[]` and `false` too), so it would reject the applicant for a score
nobody measured. A numeric string is text, not a number: `'700'` is not greater than `600`. Convert it in the stage
that reads it. A number and a bigint are different kinds, and so is a boxed `new Number(5)`. With `enableDevMode()`,
a console warning names the operator, the key and the two kinds when two present values have no order between them.
It never prints a value, and it names no kind for a key or a threshold the run masks.

**Same value** (`eq`, `ne`, `in`, `notIn`) is one equality: `===`, plus `NaN` is the same value as `NaN`, and two Dates
are the same value when their times are. Any other object or array is the same value only as itself. Committed state
holds a copy, never the rule's own object, so compare one of its fields instead.

The two laws agree: two values in an order are "at most" and "at least" each other exactly when they are the same
value. `NaN`, and a Date that holds no time, is the same value as itself and in no order with anything.

**A Date is told by what it is.** Its time is read from the Date itself, so a Date made in another realm counts, and an
object that only looks like one (a Proxy around a Date) does not. No method of a Date, and no `valueOf` or `toString`
of any threshold object, runs during a comparison.

Pinned by `test/lib/filter/unit/comparison-laws.test.ts` and its property companion.

> **Empty filter NEVER matches (anti-vacuous-truth).** `when: {}` returns
> `matched: false` — this deliberately **inverts the Prisma/SQL `where: {}`
> intuition** ("match everything"). In a decision rule, a rule that asserts
> nothing must not win a branch on vacuous truth; the catch-all belongs in
> `decide()`'s explicit `defaultBranch`. Unknown operators (e.g. a typo like
> `gle`) also never match — with `enableDevMode()` a console warning names
> the bad operator and key.

## Security

- Prototype pollution denylist: `__proto__`, `constructor`, `prototype`, etc. silently fail the rule
- `in`/`notIn` array size capped at 1000 elements (DOS prevention)
- Unknown operators fail the rule (not silently match)
- Empty filter returns `matched: false` (prevents vacuous truth)
- Redacted values show `[REDACTED]` in evidence (via ReadEvent.redacted flag)

### Under a redaction policy

Evidence is served where it is built, so there is one form everywhere and no second scrub on the way out. `decide/` holds no rule: it asks the scope's port (`ScopeRuntimeTarget · decisionEvidenceRule`) for answers from `RedactionRule · evidenceRule`.

| Field | Served by | Travels to |
| --- | --- | --- |
| `conditions[].threshold` | `RedactionRule · serveThreshold`, the one law. Served: one frozen copy. Masked: the placeholder plus `thresholdRedacted: true` | the returned result, `onDecision` / `onSelected`, narrative, control rows, `capture-history` |
| `conditions[].actualSummary` | `verdictAt`, not the marked set; `redacted: true` when masked | the same |
| `matchError` | `RedactionRule · retainStageText`, at `errors.matchError` | the same, and the dev-mode warning. The narrative prints only a count |
| a function rule's `matched` | The row assembler (`filter/firstMatch.ts · functionRow`): the truthiness of what the rule returned, never the return itself, so `(s) => s.token` leaves no value | the same |
| `label`, `defaultLabel`, and the ids in `chosen`, `default` and `rules[].branch` | Nothing: author text. Do not build one from a selected value | the same |

A `$break(reason)` follows the same law at `logs.breakReason`, served once in `engine/handlers/breakFlag.ts`. It reaches only `onBreak`, the parent's propagated event included.

Under an active rule a threshold is read once. `serveThreshold` makes one detached, frozen copy, checks that copy and stores it, so what the check saw is what every reader gets, and an edit to the original afterwards reaches nothing. The rule itself still runs on the original. With no policy the row keeps the value itself, the same reference, and nothing reads it.

The copy is read from property descriptors, so a getter never runs. It holds primitives, plain objects, dense lists and `Date`s (one number and nothing else). Anything else, at any depth, is a hole even under a rule that selects nothing in it: an accessor, a non-enumerable or symbol key (a hidden `toJSON`), a function, a symbol, a `Map`, a `Set`, a class instance, a sparse list, a list with named keys, or a Proxy.

A threshold that is itself a scope handle (`{ in: s.allowed }`) is copied from the state behind it, without its traps. A handle inside an object the stage built is a Proxy like any other. A foreign Proxy's traps can run during the read, because JavaScript has no Proxy test that runs no author code: `structuredClone` refuses a Proxy unasked but runs a plain object's getters. So the descriptor walk goes first and the clone then tests every object it reached. The traps' answers never reach a reader.

`matchError` and a break reason are strings once made, so nothing can change them afterwards. An object where text belongs, such as an `Error` whose `message` is one, is a hole: its `toString` would run after the sources were asked.

A read counts when it hands the stage a value (`StageContext · taintedReads`). A key listing hands over names, so `Object.keys(s)` and `for…in` never count (`StageContext · inspectValue`). `JSON.stringify(s)` and `{ ...s }` count when their `get` reads reach a selected key, and a whole-state read counts when it holds a selected name at any depth (`RedactionRule · holdsSelected`).

**What stays uncovered.** A rule's `label`; a value the stage did not read in this stage; a selected name inside a `Map` or `Set` in the stage's args or in a whole-state read; a value inside a key the state rule leaves clear (`keys: ['a.ssn']` does not select `a` written whole, so use `fields`); a stage that edits the evidence object `decide()` returned, which is writing evidence by hand; a threshold checked before the run's first mark, under no policy; and a custom scope port with no `decisionEvidenceRule`, which keeps the reference. See `docs/guides/scope.md`, "Decision evidence and break reasons".

## Narrative Output

Filter evidence:

```
[Condition]: It evaluated Rule 0 "Good credit": creditScore 750 gt 700 check, dti 0.38 lt 0.43 check, and chose approved.
```

**The story counts rules from zero.** The sentence prints the evidence's `ruleIndex`, which starts at 0 (`defaultRenderDecision`): the first rule reads `Rule 0`, the second `Rule 1 "label"`. The label is the stable name; the number is the position in the array you passed. The sentence's text is pinned and is not changed in a minor release.

Function evidence:

```
[Condition]: It examined "Complex case": creditScore=750, dti=0.38, and chose manual-review.
```

Default branch (labelled, and the unchanged unlabelled line beneath it):

```
[Condition]: No rules matched, fell back to default "No rule fired — asset stays protected": Protect.
[Condition]: No rules matched, fell back to default: Protect.
```

## The same evidence, for retries (10.1)

A retry-or-stop decision is a `DecisionEvidence` too: the attempt runner evaluates `retryRules(policy)`
(`attempt/decision.ts`) — six ordinary `decide()` rules over an attempt's inputs, default `retry` — and keeps the
evidence on each `AttemptRecord.decision`. It has no scope, so it evaluates the rows itself (`decideAttempt`, on the
first-match core `decide()` and `decideFromFacts` share — `filter/firstMatch.ts`; the filter rows come from the same
`evaluateFilter` decide() uses, `filter/evaluator.ts`, a leaf module of its own since P2), and `test/lib/attempt/property` pins that they equal what
`decide(scope, retryRules(policy), { branch: 'retry', label: 'retryable' })` records for the same inputs. One
evidence shape, so a renderer or an agent that reads a decider reads a retry the same way. `types.ts` is an L0 leaf
for that reason: the frame's snapshot type names it through `AttemptRecord`.
