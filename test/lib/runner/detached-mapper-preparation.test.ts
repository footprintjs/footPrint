import { SharedMemory } from 'foottrace/write';
import { expect, it, vi } from 'vitest';

import { mapperScope } from '../../../src/lib/engine/handlers/mapperScope.js';
import { applyOutputMapping } from '../../../src/lib/engine/handlers/SubflowInputMapper.js';
import { detachedMapperPreparation } from '../../../src/lib/memory/detachedMapperPreparation.js';
import { RedactionRule } from '../../../src/lib/memory/redaction.js';
import { StageContext } from '../../../src/lib/memory/StageContext.js';

const refusal = 'Native mount preparation value is unavailable or unsupported';
const preparation = () =>
  detachedMapperPreparation(new StageContext('', 'Selected mount', 'selected', new SharedMemory()));

it('retains aliases within private data and publishes an independent prepared graph', () => {
  const prep = preparation();
  const nested = { labels: ['initial'] };
  const parent = { first: nested, second: nested };
  const draft = prep.read(parent) as typeof parent;
  expect(draft.first).toBe(draft.second);
  expect(prep.read(nested)).toBe(draft.first);
  draft.first.labels.push('working');
  expect(nested.labels).toEqual(['initial']);
  const result = prep.finish({ returned: draft.second });
  expect(result.returned.labels).toEqual(['initial', 'working']);
  draft.second.labels.push('later');
  expect(result.returned.labels).toEqual(['initial', 'working']);
});

it('keeps a refused read effective when the caller tries to finish afterward', () => {
  const prep = preparation();
  const local = { visible: true };
  expect(prep.fallback(local, 'visible', local)).toBe(true);
  expect(prep.fallback(local, Symbol.iterator, local)).toBeUndefined();
  expect(() => prep.fallback(local, 'missing', local)).toThrow(refusal);
  expect(() => prep.read(1)).toThrow(refusal);
  expect(() => prep.finish({ accepted: true })).toThrow(refusal);
});

it.each([new Date(0), new Map(), () => 1, Symbol('unsupported'), new Array(4097)])(
  'refuses unsupported or oversized data',
  (value) => {
    expect(() => preparation().read(value)).toThrow(refusal);
  },
);

it('limits nesting and refuses accessor or symbol output data before evaluating it', () => {
  let nested: unknown = 'leaf';
  for (let depth = 0; depth < 66; depth++) nested = { nested };
  expect(() => preparation().read(nested)).toThrow(refusal);
  let invoked = false;
  const result = {
    get selected() {
      invoked = true;
      return 'value';
    },
  };
  expect(() => preparation().finish(result)).toThrow(refusal);
  expect(invoked).toBe(false);
  expect(() => preparation().finish({ [Symbol('unsupported')]: 'value' })).toThrow(refusal);
  const privateValue = Object.assign(Object.create(null) as Record<string, unknown>, { flag: true });
  const finished = preparation().finish(privateValue);
  expect(Object.getPrototypeOf(finished)).toBeNull();
  expect(finished.flag).toBe(true);
});

it('preserves cycles within a bounded data-only copy', () => {
  const original: { back?: object } = {};
  original.back = original;
  const copied = preparation().finish(original);
  expect(copied).not.toBe(original);
  expect(copied.back).toBe(copied);
});

it('admits mapper output before normalizing a forwarded view or walking an oversized array', () => {
  const context = new StageContext('', 'Selected mount', 'selected', new SharedMemory());
  const prep = detachedMapperPreparation(context);
  const view = mapperScope(context, 'outputMapper', prep);
  const read = vi.fn(() => 1);
  const stage = vi.spyOn(context, 'setGlobal');
  try {
    const oversized = new Array(4097);
    Object.defineProperty(oversized, '4096', { enumerable: true, get: read });
    const unqualified = [
      {
        forwarded: view.scope,
        get count() {
          return read();
        },
      },
      { selected: oversized },
    ];
    for (const raw of unqualified) {
      expect(() =>
        applyOutputMapping({}, view.scope, context, { outputMapper: () => raw }, undefined, undefined, prep),
      ).toThrow(refusal);
    }
    expect(read).not.toHaveBeenCalled();
    expect(stage).not.toHaveBeenCalled();
  } finally {
    view.close();
    stage.mockRestore();
  }
});

function selectedParent() {
  const data = { payload: { secret: 'private', label: 'visible' }, token: { value: 'synthetic-token' } };
  const context = new StageContext('', 'Selected mount', 'selected', new SharedMemory());
  for (const [key, value] of Object.entries(data)) context.setGlobal(key, value);
  context.commit();
  const rule = new RedactionRule({ fields: { payload: ['secret'] }, keys: ['token'] });
  const prep = detachedMapperPreparation(context);
  return { context, data, rule, prep, parent: mapperScope<typeof data>(context, 'outputMapper', prep) };
}

it('carries the remembered field and whole-key verdicts through admitted output identities', () => {
  const { context, data, rule, prep, parent } = selectedParent();
  try {
    const mapped = applyOutputMapping(
      {},
      parent.scope,
      context,
      {
        outputMapper(_out, scope) {
          return { alias: scope.payload, planted: { tokenValue: scope.token.value }, forwarded: scope };
        },
      },
      rule,
      undefined,
      prep,
    );
    expect(mapped?.forwarded).toEqual(data);
    expect(mapped?.alias).toBe((mapped?.forwarded as typeof data).payload);
    expect(rule.verdict(['alias'])).toMatchObject({ kind: 'fields', paths: ['secret'] });
    expect(rule.verdict(['forwarded', 'payload', 'secret']).kind).toBe('whole');
    expect(rule.verdict(['forwarded', 'payload', 'label']).kind).toBe('clear');
    expect(rule.verdict(['forwarded', 'token']).kind).toBe('whole');
    expect(rule.verdict(['planted']).kind).toBe('whole');
  } finally {
    parent.close();
  }
});

it('does not evaluate a getter added to a selected draft during masking inheritance', () => {
  const { context, rule, prep, parent } = selectedParent();
  const read = vi.fn(() => 'synthetic');
  const stage = vi.spyOn(context, 'setGlobal');
  try {
    expect(() =>
      applyOutputMapping(
        {},
        parent.scope,
        context,
        {
          outputMapper(_out, scope) {
            Object.defineProperty(scope.token, 'unsupported', { enumerable: true, get: read });
            return { apparentData: 1 };
          },
        },
        rule,
        undefined,
        prep,
      ),
    ).toThrow(refusal);
    expect(read).not.toHaveBeenCalled();
    expect(stage).not.toHaveBeenCalled();
    expect(rule.verdict(['apparentData']).kind).toBe('clear');
  } finally {
    parent.close();
    stage.mockRestore();
  }
});

it.each([
  { form: 'edit', expected: 2 },
  { form: 'fresh', expected: 2 },
  { form: 'identity', expected: 1 },
])('keeps returned child-view data for $form with an active policy', ({ form, expected }) => {
  for (const enabled of [false, true]) {
    const context = new StageContext('', 'Selected mount', 'selected', new SharedMemory());
    const prep = enabled ? detachedMapperPreparation(context) : undefined;
    const stage = vi.spyOn(context, 'setGlobal');
    const child = { count: 1 };
    const result = applyOutputMapping(
      child,
      {},
      context,
      {
        outputMapper(draft) {
          if (form === 'fresh') return { count: draft.count + 1 };
          if (form === 'edit') draft.count++;
          return draft;
        },
      },
      new RedactionRule({ keys: ['unrelated'] }),
      undefined,
      prep,
    );
    expect(result).toEqual({ count: expected });
    expect(stage).toHaveBeenCalledExactlyOnceWith('count', expected);
    expect(child.count).toBe(1);
    stage.mockRestore();
  }
});

it('keeps plain additions and deletions on a returned selected view and inherits its field mask', () => {
  const { context, rule, prep, parent } = selectedParent();
  try {
    const result = applyOutputMapping(
      {},
      parent.scope,
      context,
      {
        outputMapper(_out, scope) {
          const edited: { secret: string; label?: string; added?: string } = scope.payload;
          edited.added = 'new';
          delete edited.label;
          return { selected: edited, forwarded: scope };
        },
      },
      rule,
      undefined,
      prep,
    );
    expect(result?.selected).toEqual({ secret: 'private', added: 'new' });
    expect((result?.forwarded as { payload: unknown }).payload).toEqual({ secret: 'private', label: 'visible' });
    expect(rule.verdict(['selected', 'secret']).kind).toBe('whole');
    expect(rule.verdict(['selected', 'added']).kind).toBe('clear');
  } finally {
    parent.close();
  }
});

it.each(['count', 'new'])('refuses an authored accessor named %s on the native child view', (key) => {
  const context = new StageContext('', 'Selected mount', 'selected', new SharedMemory());
  const prep = detachedMapperPreparation(context);
  const read = vi.fn(() => 2);
  const stage = vi.spyOn(context, 'setGlobal');
  try {
    expect(() =>
      applyOutputMapping(
        { count: 1 },
        {},
        context,
        {
          outputMapper(draft) {
            Object.defineProperty(draft, key, { enumerable: true, get: read });
            return draft;
          },
        },
        new RedactionRule({ keys: ['unrelated'] }),
        undefined,
        prep,
      ),
    ).toThrow(refusal);
    expect(read).not.toHaveBeenCalled();
    expect(stage).not.toHaveBeenCalled();
  } finally {
    stage.mockRestore();
  }
});

it('refuses a returned taint view that exceeds the descriptor budget', () => {
  const context = new StageContext('', 'Selected mount', 'selected', new SharedMemory());
  const prep = detachedMapperPreparation(context);
  const read = vi.fn(() => 2);
  const stage = vi.spyOn(context, 'setGlobal');
  const child = Object.fromEntries(Array.from({ length: 4096 }, (_, key) => [key, 1]));
  try {
    expect(() =>
      applyOutputMapping(
        child,
        {},
        context,
        {
          outputMapper(draft) {
            Object.defineProperty(draft, 'tail', { enumerable: true, get: read });
            return draft;
          },
        },
        new RedactionRule({ keys: ['unrelated'] }),
        undefined,
        prep,
      ),
    ).toThrow(refusal);
    expect(read).not.toHaveBeenCalled();
    expect(stage).not.toHaveBeenCalled();
  } finally {
    stage.mockRestore();
  }
});

it('shares a detached copy when a raw child result precedes its unedited tracked view', () => {
  const context = new StageContext('', 'Selected mount', 'selected', new SharedMemory());
  const prep = detachedMapperPreparation(context);
  const original = { count: 1, details: { label: 'original' } };
  const mapped = applyOutputMapping(
    original,
    {},
    context,
    {
      outputMapper(view) {
        expect(view).not.toBe(original);
        return { raw: original, watched: view };
      },
    },
    new RedactionRule({ keys: ['unrelated'] }),
    undefined,
    prep,
  );
  expect(mapped?.raw).toEqual(original);
  expect(mapped?.watched).toBe(mapped?.raw);
  expect(mapped?.raw).not.toBe(original);
  original.details.label = 'later';
  expect(mapped?.raw).toEqual({ count: 1, details: { label: 'original' } });
});
