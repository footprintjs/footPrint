# Optional chart test kit — Step 1

Import `footprintjs/testing`. It composes public engine and Foottrace doors; it
changes no native engine behavior. Delivery parity is Step 2 and is absent here.

- `comparePauseResume`: a fresh unpaused reference and native paused arm, declared
  occurrences/answers, finite answer cap, same or JSON/fresh-executor resume,
  selected business observation and a real throwing/rejecting equality assertion.
  At least one actual pause/resume must complete before asserting parity.
- `runScenario`: the underlying declared native driver, with actual subject
  checkpoints, legs, state, executor and a separate metadata controller.
- `savedReadback`: actual root address, stored entries, named public value/basis
  or folded-state queries and the same assertion port. Missing, partial and
  unsupported evidence remain explicit, with native gaps and unread rows.
- `resumeDetachedCheckpoint`: plain-data admission before one native resume.
  Native format/version checks and original rejection identity remain native.

The admitted mode and finite pause bound are captured before caller callbacks
(including the comparison controller callback) and do not expand if the caller
changes its original declaration.
Mode and budget are held separately from callback records. Caller callbacks receive
only their declared arguments, with no kit-owned receiver. Explicitly bind a caller-owned
receiver when needed; changing that object cannot change the admitted control values.

Factories, admission, answers, observations and assertions may settle by promise;
the next stage consumes only their actual result. No polling timer infers readiness.
The factory recreates chart, arguments, executors and recorders for every arm
and fresh leg. Use pure fixtures and JSON-safe checkpoint business values; an
interrupt re-enters its body and safe work remains the fixture author's job.
Initial `options` belong only to run(). The optional `resumeOptions` callback
supplies each native resume leg verbatim; no env, signal or timeout is inherited
or fabricated.
Only declared finite scenarios are tested, not all possible graph paths. The
four pinned unsupported native resume cases are caller-declared named refusals;
the kit never infers their absence by swallowing a native error.

`observe` names the business answer/final-state fields. Keep lifecycle, run IDs,
extra interrupt executions and same/fresh log identities out of that comparison;
assert their actual differences separately. `assertEqual` may return a framework matcher object or a promise, and must throw/reject on
mismatch. Completion is awaited; a boolean-returning comparator is refused. An
arbitrary no-op callback cannot be proved to be an assertion; the caller owns
that test-framework contract.

`savedReadback` binds `rootId` to `live.logAddress`, not the latest resume
`runId`. A checked query may still be an equal native unknown: preserve value,
basis and omissions. `partial` includes unavailable requested queries; it is
never an empty successful evidence claim. Root-only state/value queries are the
measured surface; child-part authority and serialized narrative are outside it.

Zero-pause scenarios use `runScenario`; `comparePauseResume` requires actual
resume evidence before it asserts equality.

The three converted test declarations in
`test/lib/pause/resume-real-chart.property.test.ts` retain 160 cases per mode,
all original placements, counts, marks, sibling checks and timeouts. Subject
failures/cancellation propagate; no retry, wait timer, provider or Browser call
is introduced. Public checkpoint admission is narrower than trusted native
checkpoint support; see [checkpoint](./checkpoint/README.md).
