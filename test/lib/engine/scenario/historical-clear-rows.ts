import { createRequire } from 'node:module';

import type { CommitBundle } from 'foottrace';
import semver from 'semver';

import { takeClearMarks } from './clear-mark-law.js';

// CI replaces the locked dependency in the historical jobs. The installed
// v3 and v4 writers must produce no clear marks.
const peer = createRequire(import.meta.url)('foottrace/package.json');
if (peer?.name !== 'foottrace' || typeof peer.version !== 'string' || !semver.valid(peer.version)) {
  throw new Error('Cannot identify the installed Foottrace writer');
}
const major = semver.major(peer.version);
if (![3, 4, 5].includes(major)) throw new Error(`Unverified Foottrace writer ${peer.version}`);
const predatesMarks = major < 5;

export type LogForComparison = (log: readonly CommitBundle[]) => readonly CommitBundle[];

/**
 * Pre-v5 byte references cannot include a clear mark. Pin its exact placement
 * and prove each live operand before serializing. Keep the live log for folds
 * and queries. Only the comparison rows are copied.
 */
export function historicalRows(stage: string, path: string, marked: readonly number[]): LogForComparison {
  const positions = predatesMarks ? [] : marked;
  return (log) => {
    let seen = 0;
    const compared = log.map((bundle) => {
      if (!bundle.trace.some((row) => Object.hasOwn(row, 'cleared'))) return bundle;
      const trace = bundle.trace.map((row, index) => {
        if (!Object.hasOwn(row, 'cleared')) return row;
        if (bundle.runtimeStageId !== stage || row.path !== path || index !== positions[seen]) {
          throw new Error(`Unexpected clear at ${bundle.runtimeStageId} row ${index} (${row.path})`);
        }
        seen++;
        return { ...row };
      });
      takeClearMarks({ overwrite: bundle.overwrite, trace });
      return { ...bundle, trace };
    });
    if (seen !== positions.length) throw new Error(`Missing clear at ${stage} row ${positions[seen]} (${path})`);
    return compared;
  };
}

/** The record and attention pins run the same scenarios and must prove the same rows. */
export function historicalScenario(name: string, capture: Record<string, unknown>): Record<string, unknown> {
  const project = (value: unknown, stage: string, key: string, index: number) => {
    const snapshot = value as { commitLog: CommitBundle[] };
    return { ...snapshot, commitLog: historicalRows(stage, key, [index])(snapshot.commitLog) };
  };
  if (name === 'redactionMarks') return { ...capture, paused: project(capture.paused, 'again#1', 'pin', 1) };
  if (name === 'readTiers') return { ...capture, snapshot: project(capture.snapshot, 'after-first-write#1', 'x', 0) };
  if (name === 'verbs') {
    const full = capture.full as { snapshot: unknown };
    return { ...capture, full: { ...full, snapshot: project(full.snapshot, 'change#1', 'temp', 2) } };
  }
  return capture;
}
