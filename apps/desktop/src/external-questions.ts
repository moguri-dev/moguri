import type { ExternalQuestion, ExternalQuestionAnswer } from "@moguri-dev/sdk";

/** What the user has chosen and typed so far for one question of a Claude Code session. */
export interface QuestionInput { choices: number[]; text: string }
export const emptyInputs = (questions: readonly ExternalQuestion[]): QuestionInput[] => questions.map(() => ({ choices: [], text: "" }));
/** Choosing an option again takes it back. Where only one answer is allowed, it replaces the earlier option and the typed text. */
export function chooseOption(question: ExternalQuestion, input: QuestionInput, index: number): QuestionInput {
  const chosen = input.choices.includes(index);
  if (!question.multiSelect) return { choices: chosen ? [] : [index], text: "" };
  return { ...input, choices: chosen ? input.choices.filter((choice) => choice !== index) : [...input.choices, index].sort((a, b) => a - b) };
}
export const typeAnswer = (question: ExternalQuestion, input: QuestionInput, text: string): QuestionInput =>
  ({ choices: text.trim() && !question.multiSelect ? [] : input.choices, text });
export const isAnswered = (input: QuestionInput): boolean => input.choices.length > 0 || Boolean(input.text.trim());
export const questionAnswers = (inputs: readonly QuestionInput[]): ExternalQuestionAnswer[] =>
  inputs.map(({ choices, text }) => ({ choices, ...(text.trim() ? { text: text.trim() } : {}) }));
/** One question with one answer is sent by its button. Anything else is sent together, once the user says so. */
export const answersAtOnce = (questions: readonly ExternalQuestion[]): boolean => questions.length === 1 && !questions[0]!.multiSelect;
