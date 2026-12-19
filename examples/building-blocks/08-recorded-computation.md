# Why did checkout pause?

The [example](08-recorded-computation.ts) checks for a computation-capable Foottrace peer. The default 3.5.0 writer predates this feature. A direct call on an unsupported writer refuses before reading the operands.

To test both sides in a FootPrint checkout, run `bash scripts/test-computation-rc.sh`. This tests the committed revision with exactly Foottrace 4.0.0-rc.0 in an isolated directory. Your normal engine and Why installs stay on their existing versions.

The checkout measures 805 ms. Its policy stage supplies 750 ms. The next stage compares those two recorded values once.

```ts
derive(s, 'timedOut', { queuedMs: { gt: ref('waitLimitMs') } });
```

The result is `true`. A separate decision routes to **Pause**. Change 805 to 750 to continue. Remove the assignment of 750 and the result becomes `null`. Check explicitly for true and false and send everything else to **Check policy**. This says nothing about whether a payment went through.

Use one flat numeric condition with `gt`, `gte`, `lt` or `lte`. The right side can also be a finite constant. Write to a different key that accepts booleans and null. Plain JavaScript remains available and records only the reads it observes.

## Reopen a private recording

For this synthetic example, save the `saved` JSON to a local file. With the matching peer in [Why](../../tools/why/README.md), inspect `status`. Follow the decision to `timedOut`, then its rule to both writers. The rule needs write provenance. The writer links need read sources. The branch needs the control recorder. Missing links stay unknown.

Default snapshots may contain raw application state. Keep them private. For protected exports configure redaction and the redacted mirror before execution. Redacted snapshots omit read-source references, even for an unrelated policy. Branch choices can reveal information on their own.
