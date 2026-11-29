import { describe, expect, it } from 'vitest';
import { admitDetachedCheckpoint } from './admit.ts';

const checkpoint = () => ({
  checkpointVersion: 2,
  pausedStageId: 'ask',
  sharedState: { count: 1 },
  subflowPath: [],
  subflowStates: {},
});

describe('detached plain-data admission (not native checkpoint hardening)', () => {
  it('refuses an enumerable metadata accessor without reading it', () => {
    const input = checkpoint();
    let reads = 0;
    Object.defineProperty(input, 'pausedStageId', {
      enumerable: true,
      get() {
        reads++;
        throw new Error('metadata getter');
      },
    });
    expect(admitDetachedCheckpoint(input)).toMatchObject({
      status: 'unavailable',
      reason: 'checkpoint-not-plain-data',
    });
    expect(reads).toBe(0);
  });
  it('refuses a nested accessor without reading it', () => {
    const input = checkpoint();
    let reads = 0;
    Object.defineProperty(input.sharedState, 'payload', {
      enumerable: true,
      get() {
        reads++;
        return 1;
      },
    });
    expect(admitDetachedCheckpoint(input).status).toBe('unavailable');
    expect(reads).toBe(0);
  });
  it('detaches valid plain data without changing caller ownership', () => {
    const input = checkpoint();
    const result = admitDetachedCheckpoint(input);
    expect(result.status).toBe('admitted');
    expect(result.checkpoint).toEqual(input);
    result.checkpoint.sharedState.count = 9;
    expect(input.sharedState.count).toBe(1);
  });
  it.each([
    ['non-finite', () => ({ ...checkpoint(), pauseData: Infinity })],
    ['undefined', () => ({ ...checkpoint(), pauseData: undefined })],
    ['date', () => ({ ...checkpoint(), pauseData: new Date(0) })],
    ['function', () => ({ ...checkpoint(), pauseData() {} })],
    ['sparse array', () => ({ ...checkpoint(), pauseData: Array(1) })],
    ['symbol key', () => ({ ...checkpoint(), [Symbol('key')]: true })],
    ['interior array hole', () => ({ ...checkpoint(), pauseData: [, 1] })],
    [
      'cycle',
      () => {
        const c = checkpoint();
        c.sharedState.self = c;
        return c;
      },
    ],
  ])('names unavailable for %s rather than laundering it through JSON', (_name, make) => {
    expect(admitDetachedCheckpoint(make())).toMatchObject({
      status: 'unavailable',
      reason: 'checkpoint-not-plain-data',
    });
  });
  it('does not call a foreign toJSON', () => {
    let calls = 0;
    const input = {
      ...checkpoint(),
      toJSON() {
        calls++;
        return checkpoint();
      },
    };
    expect(admitDetachedCheckpoint(input).status).toBe('unavailable');
    expect(calls).toBe(0);
  });
});

it('leaves native format/version validation to resume rather than calling plain data unavailable', () => {
  for (const value of [{ sharedState: {} }, { ...checkpoint(), checkpointVersion: 999 }]) {
    expect(admitDetachedCheckpoint(value)).toEqual({ status: 'admitted', checkpoint: value });
  }
});

it('refuses a sparse array with a decimal property outside the array-index range', () => {
  const array = [, 1];
  array['4294967295'] = 9;
  const input = { ...checkpoint(), pauseData: array };
  expect(admitDetachedCheckpoint(input)).toMatchObject({ status: 'unavailable', reason: 'checkpoint-not-plain-data' });
});

it('accepts the dense JSON twin without adding numeric properties', () => {
  const array = [0, 1],
    input = { ...checkpoint(), pauseData: array };
  const result = admitDetachedCheckpoint(input);
  expect(result.status).toBe('admitted');
  expect(result.checkpoint.pauseData).toEqual(array);
  expect(JSON.parse(JSON.stringify(result.checkpoint))).toEqual(result.checkpoint);
});
