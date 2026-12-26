import { EventLog, SharedMemory } from 'foottrace/write';
import { expect, it } from 'vitest';

import { runPolicy } from '../../../../src/lib/memory/runPolicy';
import { StageContext } from '../../../../src/lib/memory/StageContext';

for (const commitValues of ['delta', 'full'] as const) {
  it(`removes nested and global drafts even with write tracking off (${commitValues})`, () => {
    const mem = new SharedMemory();
    const log = new EventLog({});
    const before = new StageContext('b', 'before', 'before', mem, 'b', log);
    before.setObject([], 'tags', ['here']);
    before.setGlobal('tags', ['root']);
    before.commit();

    const ctx = new StageContext('b', 'review', 'review', mem, 'b', log);
    ctx.usePolicy(runPolicy({ commitValues, writeTracking: 'off' }));
    ctx.answerRefused = () => true;
    ctx.setObject([], 'tags', undefined, false, undefined, 'delete');
    ctx.updateObject(['box'], 'leaf', { tentative: true });
    ctx.setGlobal('tags', ['draft']);
    ctx.updateGlobalContext('fresh', 'draft');

    // A concurrent edit to the very same global key must survive the refusal.
    const other = new StageContext('a', 'other', 'other', mem, 'a', log);
    other.setGlobal('tags', ['concurrent']);
    other.commit();
    ctx.commit();

    expect(mem.getState()).toEqual({ tags: ['concurrent'], runs: { b: { tags: ['here'] } } });
    expect(log.list().at(-1)?.trace).toEqual([]);
    expect(ctx.getSnapshot().stageWrites).toBeUndefined();
  });
}
