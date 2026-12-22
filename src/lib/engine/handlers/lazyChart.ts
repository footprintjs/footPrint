/**
 * lazyChart — the chart a lazy mount runs, asked for on the first visit.
 *
 * A resolver gives the chart itself, or a promise of it, so a child chart can live in a file of its own that is
 * loaded only when its branch runs: `() => import('./refund.js').then((m) => m.refundChart)`.
 *
 * WHY a chart that is already there is not awaited: an extra await would change the order in which parallel siblings
 * settle, and so the order of the commits, in every chart that has a lazy mount today.
 *
 * WHY the wait is raced with the stop signal: a load can hang. A cancelled run, a run past its deadline and a branch
 * whose fail-fast fan-out has failed must all end, and none of them can stop the load itself. One that has ended
 * before it reaches the mount does not ask at all.
 */
import type { StageNode } from '../graph/StageNode.js';
import type { BranchChart } from '../types.js';
import { raceAbort } from './StageRunner.js';
import { refuseStopped } from './stopSignal.js';

/** What a resolver that loads its chart looks like, for the message of one that does not. */
const EXAMPLE = "() => import('./child.js').then((m) => m.chart)";

/** Ask `node`'s resolver for its chart. A promise only when the resolver gave one. */
export function lazyChart(node: StageNode, stop: AbortSignal | undefined): BranchChart | Promise<BranchChart> {
  refuseStopped(stop);
  const answer: unknown = node.subflowResolver!();
  if (!isThenable(answer)) return checkedChart(node, answer);
  const load = Promise.resolve(answer);
  return (stop ? raceAbort(load, stop) : load).then((loaded) => checkedChart(node, loaded));
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return typeof (value as PromiseLike<unknown> | null | undefined)?.then === 'function';
}

function checkedChart(node: StageNode, value: unknown): BranchChart {
  if (isChart(value)) return value;
  const given = describe(value);
  throw new TypeError(
    `Lazy subflow '${node.id}': the resolver gave ${given}, not a chart. Give the built chart, or a promise of it: ${EXAMPLE}`,
  );
}

function isChart(value: unknown): value is BranchChart {
  const { root, stageMap } = (value ?? {}) as Partial<BranchChart>;
  return typeof root === 'object' && root !== null && typeof stageMap?.get === 'function';
}

/** What came instead of a chart, by its kind. Never its content: the message goes to every recorder. */
function describe(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value !== 'object') return typeof value === 'undefined' ? 'nothing' : `a ${typeof value}`;
  const given = value as { build?: unknown; default?: unknown };
  if (given.default !== undefined || Object.prototype.toString.call(value) === '[object Module]')
    return 'a whole module';
  return typeof given.build === 'function' ? 'a builder without .build()' : 'an object';
}
