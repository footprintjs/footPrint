import { readStoredRecord } from 'foottrace';

import { decide } from '../../../index.js';
import { ScenarioUnavailableError } from '../../policy.js';
import type { ReadbackContext, ReadbackState } from '../types.js';

export function loadStage(context: ReadbackContext) {
  return (scope: ReadbackState) => {
    const names = context.options.queries.map((q) => q.name);
    if (!names.length) throw new ScenarioUnavailableError('no-saved-queries');
    if (names.some((name) => typeof name !== 'string' || !name.trim()) || new Set(names).size !== names.length)
      throw new ScenarioUnavailableError('duplicate-or-empty-query-name');
    const address = context.options.live.logAddress;
    context.reason = !address
      ? 'live-log-address-unavailable'
      : address.drillPath.length
      ? 'saved-root-only'
      : address.logRunId !== context.options.rootId
      ? 'saved-root-address-mismatch'
      : undefined;
    if (context.reason) {
      scope.available = false;
      return;
    }
    context.stored = readStoredRecord(context.options.entries);
    context.root = context.stored.root(context.options.rootId);
    const root = context.root;
    context.reason = !root
      ? 'stored-root-missing'
      : !root.complete
      ? 'stored-root-incomplete'
      : root.gaps.length
      ? 'stored-record-gaps'
      : context.stored.unread.length
      ? 'stored-entries-unread'
      : undefined;
    scope.available = context.reason === undefined;
  };
}
export function routeReadback(scope: ReadbackState) {
  return decide(
    scope,
    [{ when: { available: { eq: true } }, then: 'compare', label: 'Selected saved root is readable and complete' }],
    { branch: 'unavailable', label: 'Saved evidence has a named missing or partial boundary' },
  );
}
