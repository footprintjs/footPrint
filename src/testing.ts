/**
 * Testing.
 *
 * Declared scenario laws for native pause/resume and saved public queries.
 * @module footprintjs/testing
 */
export type { CheckpointAdmission } from './testing/checkpoint/admit.js';
export { admitDetachedCheckpoint } from './testing/checkpoint/admit.js';
export { resumeDetachedCheckpoint } from './testing/checkpoint/resume.js';
export { comparePauseResume } from './testing/compare.js';
export { PAUSE_LIMITATIONS, ScenarioUnavailableError } from './testing/policy.js';
export type { QueryObservation, ReadbackOptions, SavedQuery } from './testing/readback.js';
export { savedReadback } from './testing/readback.js';
export { runScenario } from './testing/scenario.js';
export type {
  PauseLimitation,
  PauseResumeScenario,
  ResumeMode,
  RunScenarioOptions,
  ScenarioArm,
  ScenarioRun,
} from './testing/types.js';
