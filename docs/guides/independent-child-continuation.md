# Wait for an independent child chart

Use `footprintjs/child-continuation` when a host runs a child with its own `FlowChartExecutor` and needs to store the child's pending approval with the exact parent call. A directly mounted subflow already pauses through the parent. Its existing API and checkpoint are unchanged.

Create a continuation with the host's exact parent-call occurrence and its admitted immutable implementation identity. Resolve that identity to a fresh executor for each admitted leg. Start with `{ kind: 'new' }` and advance with `{ kind: 'start' }`. A waiting outcome offers a gate, native pause data for the host and a private JSON string in `saved`. Store the string in the host's current waiting slot and project only the question the caller may see.

After a restart, use `{ kind: 'restore', saved }` from that slot. Advance the child with `{ kind: 'answer', gate, answer }`. With an `interrupt()` pause, the interrupted stage body runs again. With a declared pausable function, the separate resume half runs. The child may offer a different gate. Advance the parent only when a child `finished` result is available and the parent's scheduler permits it.

One handle accepts one live leg at a time. A matching answer spends its gate when native execution starts. Another wait replaces that gate. The host must recheck authorization and atomically claim its current waiting revision before a worker resumes it. A fresh process cannot detect an older copy if the host supplies it as current. Keep the saved envelope and raw approval input in the host's private path. The continuation admits one native wait at a time. Native fork waits still work through the executor's existing mounted path.

## Take a committed terminal disposition

A host can also require a private disposition from the last stage of a serial child. Call `declareTerminalDisposition(['approved', 'declined'])` when defining the chart. The terminal body or its native resume half calls `offer(scope, value)` once with its own stage scope. After building the chart, call `register(chart, terminalNode)` with the exact last node reached through the chart's `root` and `next` nodes. Keep the registration with the immutable implementation served by the loader.

Pass the registration as the fourth argument to `createChildContinuationWithTerminalDisposition`. The loader must return a native executor constructed with that exact chart. The selected start or resume method and the checkpoint method must be the original native methods. A mismatch gives `missing-child` before the body enters or the gate is spent. After `advance` returns `finished`, immediately call `takeTerminalDisposition()`. The result ties the stage's business value to the native commit, run, runtime stage, attempt and consumed gate. A second take yields `undefined`. An unproven or cancelled completion also yields `undefined`. A native rejection still reaches the caller unchanged. The stage must offer a fresh value on every attempt that can finish the chart.

On a cold restart, rebuild the registered chart in the new process and resume its saved v2 wait as usual. The disposition does not travel in that wait, the ordinary result or the recording. Keep the private receipt in the host's current dispatch path. The host still checks its current authorization and exact parent claim before acting.

## Native execution limits

- **Don't share an executor between concurrent runs.** A second `run()` rejects with `RunInFlightError`.
- **Don't do what cannot run twice before `interrupt()`.** Resume re-runs the stage from its top. A pause inside a lazy subflow or an `.addParallelForEach()` branch cannot resume.
