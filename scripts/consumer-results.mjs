/** Compare opted-in Vitest commands without treating two different failed tests as the same failure. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { quote } from './audit-process.mjs';

/** Suite titles and test titles are separate fields. Never print consumer-controlled names as workflow commands. */
export function vitestOutcomes(report, dir) {
  const outcomes = new Map();
  let failures = 0;
  for (const file of report.testResults) {
    const before = failures;
    for (const test of file.assertionResults) {
      if (
        !Array.isArray(test.ancestorTitles) ||
        !test.ancestorTitles.every((part) => typeof part === 'string') ||
        typeof test.title !== 'string'
      )
        return null;
      const key = JSON.stringify([relative(dir, file.name), test.ancestorTitles, test.title]);
      if (test.status === 'failed') failures++;
      if (!outcomes.has(key)) outcomes.set(key, test.status);
      else if (outcomes.get(key) === 'failed' || test.status === 'failed' || outcomes.get(key) === 'ambiguous failure')
        outcomes.set(key, 'ambiguous failure');
      else outcomes.set(key, 'ambiguous');
    }
    // An import error or suite hook can fail without identifying any failed assertion.
    if (file.status === 'failed' && failures === before) outcomes.set(null, 'incomplete');
  }
  if (!failures || failures !== report.numFailedTests) return null;
  return outcomes;
}

/** Keep the normal reporter and exit status. A fallback must not be able to reuse a stale report. */
export function runCheck(check, dir, vitestCheck, runCommand) {
  if (check !== vitestCheck) return runCommand(check, dir);
  const folder = mkdtempSync(join(tmpdir(), 'consumer-results-'));
  const file = join(folder, 'results.json');
  try {
    const step = runCommand(`${check} -- --reporter=default --reporter=json --outputFile.json=${quote(file)}`, dir);
    if (step.ok) return step;
    try {
      return { ...step, outcomes: vitestOutcomes(JSON.parse(readFileSync(file, 'utf8')), dir) };
    } catch {
      return { ...step, outcomes: null };
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * Compare a failed check with its published counterpart. A green published command or an individual
 * green published test triggers the same fresh-workspace repeat. Only matching failures are excused.
 */
export function comparison(step, published) {
  const other = published.find(({ key }) => key === step.key);
  if (other?.ok) return 'BLOCKING';
  if (step.outcomes === undefined && other?.outcomes === undefined) return 'own failure';
  if (!step.outcomes || !other?.outcomes) return 'no verdict';
  let incomplete = step.outcomes.has(null);
  for (const [key, outcome] of step.outcomes) {
    if (outcome === 'ambiguous failure') incomplete = true;
    if (outcome !== 'failed') continue;
    const status = other.outcomes.get(key);
    if (status === 'passed') return 'BLOCKING';
    if (status !== 'failed') incomplete = true;
  }
  return incomplete ? 'no verdict' : 'own failure';
}

/**
 * The first comparison: a step red on the candidate and green on the published footprintjs would
 * block. An entry with `fallback: false` (a migration branch, which cannot build on the published
 * footprintjs at all) has no published leg to compare with: any red step would block.
 */
export function compare(candidate, published, fallback) {
  const red = candidate.filter((step) => !step.ok);
  if (red.length === 0) return 'pass';
  if (!fallback) return candidate[0].ok ? 'BLOCKING' : 'no verdict';
  if (!published?.[0].ok) return 'no verdict';
  const verdicts = red.map((step) => comparison(step, published));
  if (verdicts.includes('BLOCKING')) return 'BLOCKING';
  return verdicts.includes('no verdict') ? 'no verdict' : 'own failure';
}

/** A red command can contain a recovered candidate-only test and a still-red shared test. */
export function retryStatus(first, baseline, retry) {
  if (retry.ok) return 'green';
  if (!first?.outcomes || !baseline?.outcomes) return 'red';
  if (!retry.outcomes) return 'unknown';
  let incomplete = comparison(first, [baseline]) !== 'BLOCKING' || first.outcomes.has(null);
  for (const [key, status] of first.outcomes) {
    if (status === 'ambiguous failure') incomplete = true;
    if (status !== 'failed' || baseline.outcomes.get(key) === 'failed') continue;
    if (baseline.outcomes.get(key) !== 'passed') {
      incomplete = true;
      continue;
    }
    const next = retry.outcomes.get(key);
    if (next === 'failed') return 'red';
    if (next !== 'passed') incomplete = true;
  }
  return !incomplete && comparison(retry, [baseline]) === 'own failure' ? 'recovered' : 'unknown';
}

/** Explain why a red command paired with a red command may still need a repeat. */
export function noteComparisons({ candidate, published, notes }) {
  if (!published?.[0].ok) return;
  for (const step of candidate) {
    if (step.ok || step.outcomes === undefined || published.find((other) => other.key === step.key)?.ok) continue;
    const verdict = comparison(step, published);
    if (verdict === 'no verdict') notes.add(`${step.key}: could not compare the failed tests on both legs`);
    if (verdict === 'BLOCKING') notes.add(`${step.key}: at least one failed test passed on the published leg`);
  }
}
