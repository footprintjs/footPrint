/**
 * refusal — the two failures that must end the run as themselves: a question that could not be asked, and an answer
 * that its step refused. Kept, contained, retried or wrapped, either would let the run go past a question.
 */
import { isRefusedAnswer } from './refuseAnswer.js';
import { isRefusedQuestion } from './refusedQuestion.js';

export function isRefusal(error: unknown): boolean {
  return isRefusedQuestion(error) || isRefusedAnswer(error);
}
