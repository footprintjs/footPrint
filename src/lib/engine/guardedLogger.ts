/**
 * GuardedLogger: the app's logger, as the engine calls it.
 *
 * A logger is the app's own code, and it may throw: a closed stream, or a `JSON.stringify` of an error that holds
 * itself. The engine mostly calls it while a step's failure is on its way up. A throw there would take that failure's
 * place: `run()` would reject with it, `catchError` would lose what it keeps, and an error that must end the run, such
 * as a question that cannot be asked, would pass for an ordinary one that a branch may contain. So a throw stays here.
 * Dev mode says so, as it does for a recorder that throws. What the logger returns is handed on: a caller may watch it.
 */
import { isDevMode } from '../devMode.js';
import { thrownText } from '../errors/errorInfo.js';
import type { ILogger } from './types.js';

export class GuardedLogger implements ILogger {
  constructor(private readonly logger: ILogger) {}

  info(...line: unknown[]): unknown {
    return this.call('info', line);
  }

  log(...line: unknown[]): unknown {
    return this.call('log', line);
  }

  debug(...line: unknown[]): unknown {
    return this.call('debug', line);
  }

  error(...line: unknown[]): unknown {
    return this.call('error', line);
  }

  warn(...line: unknown[]): unknown {
    return this.call('warn', line);
  }

  private call(level: keyof ILogger, line: unknown[]): unknown {
    try {
      return this.logger[level](...line);
    } catch (thrown) {
      // eslint-disable-next-line no-console
      if (isDevMode()) console.warn(`[footprint] the chart's logger threw in ${level}: ${thrownText(thrown)}`);
      return undefined;
    }
  }
}
