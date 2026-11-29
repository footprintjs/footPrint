import { expect, it } from 'vitest';
import { resumeDetachedCheckpoint } from './resume.ts';

const checkpoint = () => ({
  checkpointVersion: 2,
  pausedStageId: 'ask',
  sharedState: { count: 1 },
  subflowPath: [],
  subflowStates: {},
});

it('refuses accessor metadata before making any native call', async () => {
  const input = checkpoint();
  let reads = 0;
  let calls = 0;
  Object.defineProperty(input, 'pausedStageId', {
    enumerable: true,
    get() {
      reads++;
      throw new Error('metadata getter');
    },
  });
  const result = await resumeDetachedCheckpoint(
    {
      resume() {
        calls++;
      },
    },
    input,
    true,
  );
  expect(result).toMatchObject({ status: 'unavailable', reason: 'checkpoint-not-plain-data' });
  expect({ reads, calls }).toEqual({ reads: 0, calls: 0 });
});

it('passes a detached copy and the unchanged answer exactly once', async () => {
  const input = checkpoint();
  const answer = { approved: true };
  let calls = 0;
  const nativeResult = { output: 'native' };
  const result = await resumeDetachedCheckpoint(
    {
      async resume(copy, actualAnswer) {
        calls++;
        expect(copy).toEqual(input);
        expect(copy).not.toBe(input);
        expect(actualAnswer).toBe(answer);
        copy.sharedState.count = 99;
        return nativeResult;
      },
    },
    input,
    answer,
  );
  expect(result).toEqual({ status: 'resumed', result: nativeResult });
  expect(result.result).toBe(nativeResult);
  expect(input.sharedState.count).toBe(1);
  expect(calls).toBe(1);
});

it('preserves the original native rejection, without retry or relabeling', async () => {
  const original = new Error('native format refusal');
  let calls = 0;
  await expect(
    resumeDetachedCheckpoint(
      {
        async resume() {
          calls++;
          throw original;
        },
      },
      checkpoint(),
      true,
    ),
  ).rejects.toBe(original);
  expect(calls).toBe(1);
});

it('forwards declared native options unchanged through the boundary', async () => {
  const options = { env: { suite: 'native-options' } };
  let calls = 0;
  await resumeDetachedCheckpoint(
    {
      async resume(_copy, _answer, actual) {
        calls++;
        expect(actual).toBe(options);
      },
    },
    checkpoint(),
    true,
    options,
  );
  expect(calls).toBe(1);
});
