import assert from "node:assert/strict";
import test from "node:test";
import { externalAnswerProblem, type ExternalQuestion } from "@moguri-dev/sdk";
import { answersAtOnce, chooseOption, emptyInputs, isAnswered, questionAnswers, typeAnswer } from "../apps/desktop/src/external-questions.ts";

const question = (multiSelect: boolean): ExternalQuestion => ({ question: `Generated ${multiSelect ? "many" : "one"}?`, header: null, multiSelect, options: [{ label: "First", description: null }, { label: "Second", description: "Generated" }] });

test("a question with one answer takes an option or own words, one with several takes both, and every result is one the service accepts", () => {
  const one = question(false), many = question(true), questions = [one, many], [empty] = emptyInputs(questions);
  assert.equal(isAnswered(empty!), false);
  const typed = typeAnswer(one, chooseOption(one, empty!, 0), "  Generated own words ");
  assert.deepEqual(typed.choices, []);
  assert.deepEqual(chooseOption(one, typed, 1), { choices: [1], text: "" });
  assert.deepEqual(chooseOption(one, chooseOption(one, empty!, 1), 1), { choices: [], text: "" });
  const several = typeAnswer(many, chooseOption(many, chooseOption(many, empty!, 1), 0), "Third");
  assert.deepEqual(several, { choices: [0, 1], text: "Third" });
  assert.deepEqual(chooseOption(many, several, 0).choices, [1]);
  const answers = questionAnswers([typed, several]);
  assert.deepEqual(answers, [{ choices: [], text: "Generated own words" }, { choices: [0, 1], text: "Third" }]);
  assert.equal(externalAnswerProblem(questions, answers), null);
  assert.equal(externalAnswerProblem(questions, questionAnswers([empty!, several])), null, "an empty answer skips that question");
  assert.notEqual(externalAnswerProblem(questions, questionAnswers(emptyInputs(questions))), null);
  assert.deepEqual([answersAtOnce([one]), answersAtOnce([many]), answersAtOnce(questions)], [true, false, false]);
});
