# Compare observer delivery

This comparison covers the kit's own inline and deferred flow recorder.
Worker transport and acknowledgements are outside this check. A factory
that has already attached a worker recorder is refused.

Supply a fresh chart and executor per run. The kit attaches one flow recorder
inline, then repeats with deferred delivery and cloned events. It drains each
executor before comparing ordered stage executions, loop targets, decision
rules and selected branches. A plain branch choice has an unknown rule. The rule is
`'none'` when `decide()` gave an id that names no branch and the chart's default ran.
The comparison excludes timestamps, run identifiers and full payloads.

The default limit is 10,000 observed events per run. A caller can supply a
positive safe integer in `maxEvents`. A pause, a pre-existing deferred dispatcher,
a missing execution identity, a dropped event or an incomplete drain prevents a
parity claim. The recorder detaches on success and failure. Use deterministic
fixtures with stable stage IDs. Concurrent schedules may yield different orders.

Choose a stable business value in `observe` and provide a throwing or rejecting
assertion in `assertEqual`. The returned arms contain the two event lists,
snapshots and drain results. The separate controller records the execution of
the comparison itself.
