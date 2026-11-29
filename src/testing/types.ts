import type { FlowchartCheckpoint, FlowChartExecutor, RuntimeSnapshot } from '../index.js';

export type ResumeMode = 'same' | 'cross';
export type ScenarioMode = ResumeMode | 'direct';
export type PauseLimitation =
  | 'lazy-subflow-pause'
  | 'parallel-for-each-pause'
  | 'parallel-stage-namespace'
  | 'resumed-fanout-failure-containment';

export interface ScenarioArm {
  executor: FlowChartExecutor;
  /** Initial run() arguments only; native resume owns a separate leg. */
  options?: Parameters<FlowChartExecutor['run']>[0];
}
export interface RunScenarioOptions {
  /** Fresh chart, inputs, recorder instances and executor on every call. */
  fresh: () => ScenarioArm | Promise<ScenarioArm>;
  mode: ScenarioMode;
  maxPauses: number;
  answer: (number: number, checkpoint: FlowchartCheckpoint) => unknown;
  acceptPause: (checkpoint: FlowchartCheckpoint, number: number) => boolean | Promise<boolean>;
  /** Passed unchanged to native resume; no timeout, env or signal is inferred. */
  resumeOptions?: (
    number: number,
    checkpoint: FlowchartCheckpoint,
  ) => Parameters<FlowChartExecutor['resume']>[2] | Promise<Parameters<FlowChartExecutor['resume']>[2]>;
  collectLegs?: boolean;
  /** A caller-declared native limitation, never inferred by swallowing errors. */
  limitation?: PauseLimitation;
}
export interface ScenarioRun {
  /** Metadata-only orchestration record; distinct from the subject executor. */
  controller: FlowChartExecutor;
  executor: FlowChartExecutor;
  snapshot: RuntimeSnapshot;
  state: Record<string, unknown>;
  pauses: number;
  checkpoints: FlowchartCheckpoint[];
  legs: RuntimeSnapshot[];
}
export interface PauseResumeScenario<T> extends Omit<RunScenarioOptions, 'fresh' | 'mode'> {
  fresh: (mode: 'direct' | 'pause') => ScenarioArm | Promise<ScenarioArm>;
  mode: ResumeMode;
  /** Called before work so callers can retain the metadata record on rejection. */
  onController?: (controller: FlowChartExecutor) => void | Promise<void>;
  observe: (snapshot: RuntimeSnapshot) => T;
  /** Use a throwing/rejecting test assertion; normal matcher returns are allowed. */
  assertEqual: (actual: Awaited<T>, expected: Awaited<T>) => unknown;
}
