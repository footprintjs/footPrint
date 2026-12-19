import { activateDiagnostics } from '../devMode.js';
import { createMutationDiagnostics } from './mutationDiagnostics.js';

/**
 * Enable dev-mode diagnostics across the whole library.
 *
 * When on, the library performs developer-only checks (circular references,
 * empty recorder detection, suspicious predicate shapes, etc.) and emits
 * `console.warn` messages to help you catch mistakes early.
 *
 * Call once at application startup. See devMode.ts for the full list of checks.
 *
 * @example
 * ```ts
 * import { enableDevMode } from 'footprintjs';
 * if (process.env.NODE_ENV !== 'production') enableDevMode();
 * ```
 */
export function enableDevMode(): void {
  activateDiagnostics(createMutationDiagnostics);
}
