import { expect, it } from 'vitest';
import { callPort } from './call.ts';

it('passes only declared arguments to an async method, without a kit receiver', async () => {
  let receiver;
  const record = {
    async method(...args) {
      await Promise.resolve();
      receiver = this;
      return args;
    },
  };
  expect(await callPort(record.method, 3, 'value')).toEqual([3, 'value']);
  expect(receiver).toBeUndefined();
});
it('preserves an explicitly caller-bound receiver', () => {
  const owner = {
    value: 0,
    method(value) {
      this.value = value;
      return this;
    },
  };
  expect(callPort(owner.method.bind(owner), 7)).toBe(owner);
  expect(owner.value).toBe(7);
});
it('keeps synchronous and asynchronous callback errors original', async () => {
  const error = new Error('caller failure');
  let caught;
  try {
    callPort(() => {
      throw error;
    });
  } catch (value) {
    caught = value;
  }
  expect(caught).toBe(error);
  await expect(
    callPort(async () => {
      throw error;
    }),
  ).rejects.toBe(error);
});
it('does not turn a missing required callback or thrown undefined into success', () => {
  expect(() => callPort(undefined)).toThrow(TypeError);
  let caught;
  try {
    callPort(() => {
      throw undefined;
    });
  } catch (error) {
    caught = { error };
  }
  expect(caught).toEqual({ error: undefined });
});
