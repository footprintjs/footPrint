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

Cross mode JSON-round-trips the native subject checkpoint before the answer
and resume-options callbacks. These callbacks may modify the wire. After both
callbacks, the strict plain-data admission makes a separate native-resume copy:
executor annotations cannot rewrite retained checkpoint evidence, and a callback
that adds a non-plain value is refused before native resume without calling getters.
Ordinary plain-data callback changes, declared options and native errors are preserved.
