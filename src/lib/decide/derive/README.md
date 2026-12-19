# Recorded numeric comparisons

A stage calls `derive(scope, 'timedOut', { wait: { gt: ref('limit') } })` to stage one answer. A measured wait below the limit gives `false`. A missing limit is an unknown result. Test `eq: true` and `eq: false` separately in the next decision and direct its default to investigation.

| Owner | Responsibility |
| --- | --- |
| `index.ts` | Restrict inputs to numeric fields and the destination to a writable field accepting booleans and null. |
| `rule.ts` | Validate one flat comparison before entering the scope. `ref()` names a field through an opaque, runtime-local token. |
| [Filter evaluator](../../filter/README.md) | Dispatch `gt`, `gte`, `lt` and `lte` through the existing operator table. Only finite numbers compare. |
| `scope/derivation.ts` | Resolve operands, apply the privacy policy and stage the result with permitted evidence. |

For a constant threshold, use a finite number in place of `ref('limit')`. Recreate reference tokens after loading configuration. An invalid operator, a copied token or a destination that would overwrite an input is rejected before any stage reads. Missing, null, non-finite and non-numeric inputs stage `null` over any prior answer.

Use the native stage scope and a Foottrace writer with computation support. Applications on an older peer may still run existing charts. `derive()` refuses incompatible runtimes before reading. Set `writeProvenance: 'reads-prefix'` to retain the rule and `readSources: true` to request the exact input sources. A removed or unavailable reference leaves a gap.
