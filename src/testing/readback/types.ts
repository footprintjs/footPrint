import type { readStoredRecord } from 'foottrace';

import type { RuntimeSnapshot } from '../../index.js';

export type SavedQuery = { name: string; kind: 'value'; key: string } | { name: string; kind: 'state' | 'sentences' };
export interface ReadbackOptions {
  live: Pick<RuntimeSnapshot, 'commitLog' | 'initialState' | 'logAddress'>;
  entries: Parameters<typeof readStoredRecord>[0];
  /** Actual saved ROOT log address; never assumed to equal the latest resume runId. */
  rootId: string;
  queries: readonly SavedQuery[];
  assertEqual: (actual: unknown, expected: unknown) => unknown;
}
export interface QueryObservation {
  name: string;
  status: 'checked' | 'unavailable';
  live?: unknown;
  saved?: unknown;
  reason?: string;
}
export interface ReadbackContext {
  options: ReadbackOptions;
  stored?: ReturnType<typeof readStoredRecord>;
  root?: ReturnType<ReturnType<typeof readStoredRecord>['root']>;
  reason?: string;
  rows: QueryObservation[];
}
export interface ReadbackState {
  available: boolean;
}
