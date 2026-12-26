/** The live part as HTML. The site draws it once while it is built, and the page draws it again after every run. */
import type { Because, Run, Step } from '../order/record.ts';

const MARKS: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const safe = (text: string) => text.replace(/[&<>"]/g, (mark) => MARKS[mark]!);

/** The joins that lead to this step, from the walk back the library gave. */
export function because(run: Run, id: string): readonly Because[] {
  const [found, ask]: [Because[], string[]] = [[], [id]];
  for (const from of ask) {
    for (const join of run.why.filter((one) => one.from === from)) {
      found.push(join);
      if (!ask.includes(join.to)) ask.push(join.to);
    }
  }
  return found;
}

/** What came out, for those who see the page and for those who hear it. */
export function told(run: Run): string {
  const [first, last] = [run.steps[0]!, run.steps.at(-1)!];
  return `The ${first.writes[0]![0]} is ${first.writes[0]![1]}. ${run.steps.length} steps ran, and the order arrives ${last.writes[0]![1]}.`;
}

export function view(run: Run, picked: string): string {
  const named = (id: string) => safe(run.steps.find((step) => step.id === id)?.name ?? id);
  const step = run.steps.find(({ id }) => id === picked) ?? run.steps.at(-1)!;
  const joins = because(run, step.id);
  const onTheWay = new Set([step.id, ...joins.map(({ to }) => to)]);
  const kept = (one: Step) => (one.writes.length ? one.writes.map(([key, value]) => `${safe(key)} = ${safe(value)}`).join(', ') : `took ${safe(run.fork.took)}`);
  const says = ({ from, to, kind, key }: Because) => {
    if (kind === 'data') return `<b>${named(from)}</b> read <code>${safe(key)}</code>, and <b>${named(to)}</b> wrote it.`;
    return key ? `<b>${named(from)}</b> ran because <b>${named(to)}</b> matched the rule “${safe(key)}”.` : `<b>${named(from)}</b> ran because no rule matched at <b>${named(to)}</b>, so it took the default.`;
  };
  const gaps = run.gaps.filter(({ id }) => onTheWay.has(id)).map(({ id }) => `<li class="gap">It stops at <b>${named(id)}</b>, which used your basket. That came from outside the record.</li>`);
  return `
<div class="step board live-log">
  <h3>The record</h3>
  <ol>${run.steps.map((one) => `
    <li><button type="button" data-step="${safe(one.id)}" aria-pressed="${one === step}"${onTheWay.has(one.id) ? ' data-on-the-way' : ''}>
      <code>${safe(one.id)}</code><span>${safe(one.name)}</span><span>${kept(one)}</span>
    </button></li>`).join('')}
  </ol>
</div>
<div class="step board live-step">
  <h3>Why ${step.writes.length ? `is ${safe(step.writes[0]![0])} “${safe(step.writes[0]![1])}”` : `did it take ${safe(run.fork.took)}`}?</h3>
  <ol class="live-why">${joins.map((join) => `<li>${says(join)}</li>`).join('')}${gaps.join('') || '<li>It read nothing, so nothing before it had a part in this.</li>'}</ol>
  <h3>The state after this step</h3>
  <dl>${step.state.map(([key, value]) => `<div><dt>${safe(key)}</dt><dd>${safe(value)}</dd></div>`).join('')}</dl>
  <h3>What the narrative says</h3>
  <p class="sheet live-says">${step.says.map((text) => safe(text.trim())).join('<br>')}</p>
</div>`;
}
