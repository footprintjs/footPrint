/**
 * answers — which answer an `interrupt()` call gets when its stage runs again.
 *
 * A resume runs an interrupted stage from its top, so a stage that asks two
 * questions reaches the first one again while the new answer belongs to the
 * second. The checkpoint therefore carries what the stage was already told
 * (`answeredQuestions`), and each call is matched by its QUESTION:
 *
 *   1. the question that is waiting → the new answer;
 *   2. a question already answered, reached before the new answer is used →
 *      that question's own answer, again;
 *   3. a question that differs, when either one has an `id` → pauses. The ids
 *      say it is another question, so the answer is kept for its own;
 *   4. any other question → the new answer, if no call has taken it;
 *   5. once the new answer is used, every question is a new one and pauses.
 *
 * Never by position: a stage may skip what its own state says is settled
 * (`if (scope.name === undefined) scope.name = interrupt(…)`), so the first call
 * of the second pass can be the second question. Rule 4 is for a question
 * whose text changes between two passes. An answer taken that way is not kept,
 * because nothing says which question it answered.
 */

/** One question an interrupted stage asked, and the answer it was given. */
export interface AnsweredQuestion {
  /** The `interrupt()` payload that was asked. */
  readonly question?: unknown;
  /** What `resume()` was given for it. */
  readonly answer?: unknown;
}

/** What a resume brings to the stage it runs again. */
export interface ResumeAnswer {
  /** The new answer: what `resume()` was given, handed to the stage as it is. */
  readonly answer: unknown;
  /**
   * The new answer as the next checkpoint holds it: a copy taken before the stage ran, so an edit the stage makes (in
   * this attempt or an earlier one) is not recorded as what was said. Absent when the answer cannot be copied (a
   * function, a live handle): no checkpoint could carry it. With an `id` its question is asked again, without one it
   * takes the next answer.
   */
  readonly kept?: { readonly answer: unknown };
  /** The question it answers: the checkpoint's `pauseData`. */
  readonly asked: unknown;
  /** The questions this stage was answered before that one. */
  readonly earlier?: readonly AnsweredQuestion[];
  /** Told when the new answer goes to a question that cannot be matched to the one it was given for. */
  readonly onOtherQuestion?: () => void;
}

/** The answers one pass of one stage may take. Built per pass: a retried attempt starts again. */
export class StageAnswers {
  private readonly asked: string | undefined;
  private readonly waiting: { readonly name: string | undefined; readonly past: AnsweredQuestion }[];
  private readonly given: AnsweredQuestion[] = [];
  private used = false;

  constructor(private readonly resume: ResumeAnswer) {
    this.asked = nameOf(resume.asked);
    this.waiting = (resume.earlier ?? []).map((past) => ({ name: nameOf(past.question), past }));
  }

  /** The answer for `question`, or `undefined` when the stage must pause and ask. */
  take(question: unknown): { readonly answer: unknown } | undefined {
    if (this.used) return undefined;
    const name = nameOf(question);
    const isAsked = name !== undefined && name === this.asked;
    const at = isAsked || name === undefined ? -1 : this.waiting.findIndex((earlier) => earlier.name === name);
    if (at >= 0) {
      const [{ past }] = this.waiting.splice(at, 1);
      this.given.push(past);
      // A copy: the stage may edit what it is handed, and the record is handed out again on the next pass.
      return { answer: structuredClone(past.answer) };
    }
    this.used = true;
    const isOther = !isAsked && (isId(this.asked) || isId(name));
    if ((isAsked || isOther) && this.resume.kept) {
      this.given.push({ question: this.resume.asked, answer: this.resume.kept.answer });
    }
    if (isOther) return undefined;
    if (!isAsked) this.resume.onOtherQuestion?.();
    return { answer: this.resume.answer };
  }

  /** What this pass was told before it paused, in the order it asked. It rides the checkpoint of the next question. */
  get answered(): readonly AnsweredQuestion[] {
    return this.given;
  }
}

/** The copy a checkpoint may hold of what `resume()` was given, or nothing when it cannot be copied. */
export function keptAnswer(answer: unknown): ResumeAnswer['kept'] {
  try {
    return { answer: structuredClone(answer) };
  } catch {
    return undefined;
  }
}

/**
 * What makes two questions the same one: the `id` when the payload has one,
 * else its JSON text with sorted keys. A stored checkpoint may come back with
 * its keys in another order and its dates as text. `undefined` when the payload
 * has no JSON text (a BigInt, a cycle), and such a question matches nothing.
 */
function nameOf(question: unknown): string | undefined {
  try {
    const id = (question as { id?: unknown } | null | undefined)?.id;
    if (typeof id === 'string') return `id:${id}`;
    const text = JSON.stringify(question, (_key, value: unknown) =>
      value !== null && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
        : value,
    );
    return text === undefined ? undefined : `text:${text}`;
  } catch {
    return undefined;
  }
}

/** An `id` is exact, where a text may change between two passes. */
const isId = (name: string | undefined): boolean => name?.startsWith('id:') === true;
