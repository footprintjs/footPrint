import { describe, expect, it, vi } from 'vitest';

import { admitOutsideInputNames, readDeclaredOutsideInputs } from '../../../../src/lib/attempt/outsideInputNames.js';

describe('advanced stage outside-input declarations', () => {
  it('keeps the builder diagnostic bounded when a supplied array becomes unavailable', () => {
    const revoked = Proxy.revocable(['clock'], {});
    revoked.revoke();
    expect(() => admitOutsideInputNames(revoked.proxy, 'outside')).toThrow('outside inputs must be an array');
    const refuse = vi.fn(() => {
      throw Error('private descriptor failure');
    });
    const unreadable = new Proxy(['clock'], { getOwnPropertyDescriptor: refuse });
    expect(() => admitOutsideInputNames(unreadable, 'outside')).toThrow('outside inputs must be an array');
    expect(refuse).toHaveBeenCalledTimes(1);
  });

  it('does not claim unreadable runtime declarations and returns detached valid declarations', () => {
    expect(readDeclaredOutsideInputs({ outsideInputs: ['clock', 'clock'] })).toBeUndefined();
    const names = ['clock', 'calendar'];
    const admitted = readDeclaredOutsideInputs({ outsideInputs: names });
    names[0] = 'other';
    expect(admitted).toEqual(['clock', 'calendar']);
    expect(Object.isFrozen(admitted)).toBe(true);
  });
});
