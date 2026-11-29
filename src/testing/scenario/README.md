# Native scenario driver

`chart.ts` wires start, inspect, recorded route, resume and done. Stage folders
own their effects; none imports a sibling stage. Only metadata is written to
the driver's scope. Subject execution, checkpoints, snapshots and their native
identity remain separate public objects in the context. The returned controller
exposes the orchestration record without mixing it with subject state.

The factory must recreate chart, run inputs and recorder instances. Identity
checks prove executor freshness; they cannot prove arbitrary user closures are
pure. The scenario explicitly declares supported occurrences, answers and a
finite pause cap. Native subject iteration and time limits are unchanged.
