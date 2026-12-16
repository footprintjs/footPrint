# Optional worker delivery

[Consumer guide](../../../../docs/guides/observers-deferred.md#worker-delivery) · [Offline measurements](../../../../bench/worker-recorders/README.md)

The runner imports only `binding.ts`. A private WeakMap recognizes an original recorder. An enumerable shared symbol lets another module instance or a spread copy be refused. That symbol cannot grant delivery. The transport and receiver enter through `footprintjs/worker-recorders`. No worker starts on import.

1. `recorder.ts` validates selected hook names, exposes them for attach routing and filters captured events. The existing queued tier owns capture and the shared dispatcher.
2. `plainData.ts` checks the captured payload before posting. `transport.ts` claims a dedicated sender and owns the outstanding replies, the events waiting for room, the reply deadline, counters and shutdown. A flush delivers a whole burst before any reply can arrive, so the transport holds what exceeds `maxPending` in order, up to `maxWaiting`, and posts it as replies come back. One deadline covers the next reply and each reply restarts it.
3. `protocol.ts` defines the two message shapes and public types. `listen.ts` owns the single receiver and awaits each handler before acknowledging its message.

The sender trusts the dedicated worker. Receipt IDs correlate work within that pair. They provide neither authentication nor proof of storage. No replay or recovery decision is made here.

Adjacent tests use local ports for ordering, pressure, privacy and failure controls. The [Node worker test](../../../../test/lib/runner/deferred-observers/worker.integration.test.ts) exercises the actual thread boundary.
