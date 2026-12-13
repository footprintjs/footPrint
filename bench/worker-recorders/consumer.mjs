import assert from 'node:assert/strict';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { require as load } from 'tsx/cjs/api';

import { record } from './batch.mjs';

const { listenForRecorderEvents } = load('../../src/worker-recorders.ts', import.meta.url);
assert.equal(isMainThread, false);
let verified = 0;
listenForRecorderEvents(parentPort, (envelope) => {
  assert.equal(envelope.method, 'onEmit');
  assert.equal(record(envelope.payload, workerData.workload), workerData.expected);
  verified += 1;
});
// Keep benchmark control messages off the delivery protocol.
workerData.control.on('message', () => workerData.control.postMessage(verified));
workerData.control.postMessage('ready');
