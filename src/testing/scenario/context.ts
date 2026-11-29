import type { FlowchartCheckpoint, FlowChartExecutor, RuntimeSnapshot } from '../../index.js';
import type { RunScenarioOptions, ScenarioArm, ScenarioMode } from '../types.js';

export interface DriverState {
  pending: boolean;
}
export interface DriverContext {
  options: Omit<RunScenarioOptions, 'mode' | 'maxPauses'>;
  readonly mode: ScenarioMode;
  readonly maxPauses: number;
  freshExecutor: (arm: ScenarioArm) => FlowChartExecutor;
  executor?: FlowChartExecutor;
  checkpoint?: FlowchartCheckpoint;
  checkpoints: FlowchartCheckpoint[];
  legs: RuntimeSnapshot[];
  pauses: number;
}
