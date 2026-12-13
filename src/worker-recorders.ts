/**
 * Send selected observer events to a consumer-owned worker.
 * @module footprintjs/worker-recorders
 */
export { listenForRecorderEvents } from './lib/recorder/worker/listen.js';
export type { RecorderWorkerPort, WorkerRecorderEvent, WorkerRecorderStats } from './lib/recorder/worker/protocol.js';
export { type WorkerRecorder, type WorkerRecorderOptions, workerRecorder } from './lib/recorder/worker/recorder.js';
