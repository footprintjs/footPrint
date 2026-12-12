import { parentPort, threadId } from 'node:worker_threads';
import { require as load } from 'tsx/cjs/api';

const { listenForRecorderEvents } = load('../../../../src/worker-recorders.ts', import.meta.url);
listenForRecorderEvents(parentPort, async (event) => {
  parentPort.postMessage({ threadId, event });
  if (event.payload?.name === 'hold') await new Promise((resolve) => parentPort.once('message', resolve));
});
parentPort.postMessage('ready');
