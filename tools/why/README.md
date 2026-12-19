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
The default 3.5.0 locks predate that capability. From the repository root,
run `bash scripts/test-computation-rc.sh` to exercise the committed revision
with exactly 4.0.0-rc.0 in both installs. Only the temporary test copy
accepts this RC. Both stable locks stay unchanged. In that test,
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
