/** The code of a feature: what the page shows, and the same code with all that it needs, so somebody can paste it. */
import { region } from '../model/region.ts';

export interface Code {
  readonly code: string;
  readonly whole: string;
}
/** These flows run on a clock of the site, so each build gets the same times. Everybody else waits for real. */
const WAIT = 'const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));';

/** A kind of flow stands in one file with all others, below what they import together. */
export function codeOfKind(source: string, kind: string): Code {
  const code = region(source, kind);
  const uses = (name: string) => new RegExp(`\\b${name}\\b`).test(code);
  const names = /^import \{ (.+) \} from 'footprintjs';$/m.exec(source)![1]!.split(', ').filter(uses);
  const [imports] = /^(?:import .+\n)*/.exec(code)!;
  return { code, whole: [`import { ${names.join(', ')} } from 'footprintjs';\n${imports}`.trim(), uses('wait') && WAIT, code.slice(imports.length).trim()].filter(Boolean).join('\n\n') };
}
/** A program of its own begins with its imports. What it gets from above says so there: `// In an app: const file = 'orders.jsonl';` */
export function codeOfSample(source: string): Code {
  const code = region(source, 'code');
  const given = /^\/\/ In an app: (.+)$/m.exec(source)?.[1];
  return { code, whole: given ? code.replace(/^(?:import .+\n)+/, (imports) => `${imports}\n${given}\n`) : code };
}
