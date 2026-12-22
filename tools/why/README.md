# Inspect a recorded value with `why`

Run `why` in a FootPrint checkout with Node.js 22 or newer. It reads a saved
`getSnapshot()` JSON file and explains the final recorded value of one root
state key.

```sh
npm ci --prefix tools/why
npm run --silent why -- snapshot.json answer
```

Enable [capture before the run](../../docs/guides/explain.md) and save the
snapshot with its root log address and execution tree. The command returns JSON
with the last recorded writer, the recorded dependencies behind it, and
retained writes to the same key that left its value unchanged. The output
includes reader gaps for evidence that is missing, redacted, or incomplete.
`valueBasis` describes the final recorded value, including deletion, separately
from the last writer and its evidence. Keys and record identifiers remain
visible. The command emits no state values.

For a person or a model with little room, add `--text`.

```sh
npm run --silent why -- checkout.json answer --text
```

```text
answer: last written by approve#3 (commit 3)
  approve#3 answer
    <- route#2 (control)
  route#2
    <- seed#0 score (compared gte, rule 0, condition 0)
    <- ratio#1 ratio (compared gt, rule 0, condition 1)
  ratio#1 ratio
    <- seed#0 income (read)
    <- seed#0 rate (read)
confidence: incomplete
gaps: not-collected ×7, conservative ×3
Short form. The JSON (without --text) holds more, such as the evidence for each connection.
```

It prints the first 100 connections and the first 10 same-value writes, and
counts the rest. Everything it says is in the JSON, and it holds no state values
either.

### Follow a checkout decision

Before running the chart, enable reads with `executor.setReadTracking('full')`
and attach `executor.attachCombinedRecorder(controlDepRecorder())`. Import
`controlDepRecorder` from `footprintjs/trace`. Save `executor.getSnapshot()` as
JSON. If the chosen branch writes `status`, run the following command.

```sh
npm run --silent why -- checkout.json status
```

Follow `walk.edges` from each `from` node back to its `to` node. The
`classification` on a `control` edge identifies the decision that selected
the branch. Continue to the writer of `queuedMs`. A `decide()` filter that
checked a greater-than condition can yield this excerpt.

```json
{
  "classification": "compared",
  "comparisons": [{ "op": "gt", "ruleIndex": 0, "conditionIndex": 0 }]
}
```

The indices are zero-based. The CLI omits actual values, thresholds, condition
results and rule labels. A `read` edge means only the read is known. Plain
JavaScript can read the wait and ignore it. A misspelled operator like `gle`
also gives no comparison evidence. A `built-on` edge means a write retained
some earlier state. Treat gaps and `unknown` as missing evidence.

A saved comparison can be reliable while the whole walk still says
`incomplete`. The record may show what a decision compared but lack the
individual write behind another read, or omit attention and coverage data.
Check the gaps for each connection. Attaching the decision recorder alone
cannot fill these gaps.

### Follow a recorded computation

The [two-input example](../../examples/building-blocks/08-recorded-computation.md)
needs a computation-capable Foottrace in both the engine and this tool.
The engine and tool lock the same reader. After installing both and building
the engine, run `FOOTPRINT_TEST_COMPUTATIONS=required npm run test:native --prefix tools/why`
from the repository root. In the saved checkout,
a `derived` edge leads from `timedOut` to its rule. Its `compared` edges
identify the `left` and `right` writers. One writer can have `both` roles.
The rule is a graph node and has no independent runtime step. A missing
limit leads to investigation. A value-free CLI cannot tell you the amounts,
and no comparison here proves a payment outcome.

If your application produced a bound Foottrace source-link inventory for this
same root snapshot, pass its JSON file explicitly.

```sh
npm run --silent why -- snapshot.json answer --source-links source-links.json
```

The source-link result preserves Foottrace's witnessed and declared standing
and any gaps. The inventory supplies evidence about the selected root. Without
it, source-link coverage reads `not-collected`.

The command operates on local JSON files of up to 16 MiB. Its separately locked
Foottrace reader is a checkout tool. It runs independently of the application
and its installed engine.

Run the command tests with `npm test --prefix tools/why`. To verify the command
against native saved snapshots, build FootPrint with `npm run build` and run
`npm run test:native --prefix tools/why` from the checkout.

### Which Boolean rule selected the branch?

Use `--decision-policy` only when the rule order is public and you have
permission to disclose the matching condition. The index can reveal the
Boolean value to anyone who knows that order. Without this flag Why omits
`decisionMatch`, even if the snapshot contains a policy.

For the [two-input checkout](../../examples/building-blocks/08-recorded-computation.md),
the decider tests `timedOut` for equality with `true` first and `false` second.
Supply a separate JSON file for this run and this execution. Use the root
`logAddress.logRunId` and the decider's `runtimeStageId` from the saved run.
Take the zero-based `trueRuleIndex` from the approved chart. Use `1` when the
false rule comes first. Only the evaluated conditions can be checked against
the policy. A first-rule match leaves the other rule unobserved.

```json
{
  "logRunId": "example-run",
  "runtimeStageId": "route#3",
  "key": "timedOut",
  "trueRuleIndex": 0
}
```

```sh
npm run --silent why -- checkout.json status --decision-policy policy.json
```

Ask about the branch output (`status`). The policy names the **input**
(`timedOut`). A `matched` result gives the rule and condition indices and
the runtime IDs and commit indices of the direct branch entry, decider and
input writer. The backward walk must connect all three through recorded
control and a recorded read of that comparison. This identifies the Boolean
condition that matched. Check the separate `derived` and `compared` edges for
the numerical calculation. A match cannot establish an external outcome.
Why omits the policy, labels, operand values, thresholds and condition results.

Missing or inconsistent evidence, the default branch, a different run, or
a key whose walk lacks the decision gives `{"status":"unknown"}`. The same
action can be entered by a matching rule or by default after both checks
failed. Counting checks cannot distinguish those cases. Keep the result
with the original run and its authorized policy.

The checkout pins Foottrace 4.2.0 for this feature. Older readers return
`unknown` for the selection. The [native checks](../../CONTRIBUTING.md)
require both rule orders and a fallback that enters the same branch.

### Why did the retry reach the same answer?

A checkout can pause because all the payment slots are busy. A later check can also say “pause” because the service took too long. The first check changed the stored flag. The second check evaluated a different rule.

Use Foottrace 4.1 or later in the 4.x series for both the writer and the reader. Earlier supported peers still handle ordinary runs. They reject the new option before the run starts. Enable all three options when creating the executor.

```js
const run = new FlowChartExecutor(chart, {
  captureEvaluations: true,
  readSources: true,
  writeProvenance: 'reads-prefix',
});
```

Ask Why about the final `wait` flag or about the `status` selected by the next decision. Attach the control dependency recorder for the decision path.

| JSON field | Question it answers |
| --- | --- |
| `writer` and `walk` | Which commit changed the value, and what evidence led to that change? |
| `latestEvaluation` | What did the last assignment to the requested key compute? |
| `walk.edges[].evaluationBeforeRead` | Which calculation preceded this specific recorded stage read? |

An evaluation with `stateEffect: "unchanged"` identifies the later check and its winning attempt. Follow each input's `nodeId` to the stored version of that input. A base input has no writer. A constant threshold has no input edge of its own. A key already present at startup can have an evaluation even when `writer` and `walk` are null.

An ordinary equal write can leave an `unchangedWrites` entry without a recorded rule. Missing coverage or conflicting evidence leaves an unknown evaluation. Older snapshots and redacted exports without this channel omit the new fields. In either case the earlier change path cannot answer why a retry made its decision. Only the final assignment for a given key in a committed stage is covered. A discarded attempt or intermediate assignment cannot supply a winning comparison.

Keep private snapshots and sink records protected. They can retain comparison details that the CLI omits. The CLI reports keys, identifiers, operators and read positions without operand values or results.
