import { useId, useRef, useState, type KeyboardEvent } from "react";
import { externalAnswerProblem, type ExternalApproval, type ExternalQuestion, type ExternalSession, type MoguriSdk } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { Icon } from "./Icon.tsx";
import { answersAtOnce, chooseOption, emptyInputs, isAnswered, questionAnswers, typeAnswer, type QuestionInput } from "./external-questions.ts";
import { externalTitle } from "./external-sessions.ts";

/** Questions of a Claude Code session, answered with the same box as a Moguri chat's (D116). `status` is the countdown, or how it ended. */
export function ExternalQuestionCard({ sdk, approval, questions, session, status, open }: {
  sdk: MoguriSdk; approval: ExternalApproval; questions: readonly ExternalQuestion[]; session: ExternalSession | null; status: string; open?: () => void;
}) {
  const [inputs, setInputs] = useState(() => emptyInputs(questions)), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const pending = useRef(false), id = useId(), waiting = approval.status === "waiting", atOnce = answersAtOnce(questions);
  const run = async (action: () => Promise<unknown>) => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError("");
    try { await action(); }
    catch (problem) { const text = problem instanceof Error ? problem.message : "The answer was not delivered."; console.error("External question:", text); setError(text); }
    finally { pending.current = false; setBusy(false); }
  };
  const send = (values: readonly QuestionInput[]) => {
    const answers = questionAnswers(values), problem = externalAnswerProblem(questions, answers);
    if (problem) setError(problem); else void run(() => sdk.external.answer(approval.id, answers));
  };
  const change = (index: number, input: QuestionInput) => { const next = inputs.map((value, at) => at === index ? input : value); setInputs(next); return next; };
  const choose = (index: number, option: number) => {
    if (atOnce) send(change(0, { choices: [option], text: "" }));
    else change(index, chooseOption(questions[index]!, inputs[index]!, option));
  };
  const press = (event: KeyboardEvent<HTMLElement>) => {
    if (!atOnce || busy || !waiting || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.target instanceof HTMLTextAreaElement) return;
    const option = /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : -1;
    if (questions[0]!.options[option]) { event.preventDefault(); choose(0, option); }
  };
  return <section className="user-question external-question" aria-label={`Questions from ${externalTitle(session)}`} aria-busy={busy} data-approval-status={approval.status} tabIndex={0} onKeyDown={press}>
    <header className="user-question-header"><h2><Icon name="Question" />{questions.length > 1 ? "Claude Code needs your answers" : "Claude Code needs your answer"}</h2>
      {waiting && <button type="button" className="quiet user-question-skip" disabled={busy} title="Tells Claude Code that you don't want to answer. It decides how to go on." onClick={() => void run(() => sdk.external.respond(approval.id, false))}>Don't answer</button>}</header>
    <div className="external-question-list">{questions.map((question, index) => {
      const input = inputs[index]!, name = `${id}-${index}`;
      return <div className="external-question-entry" key={index} role="group" aria-labelledby={name}>
        {question.header && <p className="fine-print">{question.header}</p>}
        <p className="question-text" id={name}>{question.question}</p>
        {question.multiSelect && <p className="fine-print">You can choose more than one.</p>}
        {question.options.length > 0 && <ul className="question-choices" aria-label="Offered answers">{question.options.map((option, at) => <li key={at}>
          <button type="button" disabled={busy || !waiting} aria-pressed={input.choices.includes(at)} aria-keyshortcuts={atOnce ? String(at + 1) : undefined} onClick={() => choose(index, at)}>
            <kbd className="question-choice-key" aria-hidden="true">{input.choices.includes(at) ? "✓" : at + 1}</kbd><span><strong>{option.label}</strong>{option.description && <small>{option.description}</small>}</span></button></li>)}</ul>}
        {waiting && <div className="question-other"><textarea rows={1} value={input.text} maxLength={8192} readOnly={busy} aria-label={`Your own answer to: ${question.question}`} placeholder="Your own answer"
          title="Enter sends; Shift+Enter adds a line. Never enter credentials." onChange={(event) => change(index, typeAnswer(question, input, event.target.value))}
          onKeyDown={(event) => { if (event.key !== "Enter" || event.nativeEvent.isComposing || event.shiftKey || event.altKey) return; event.preventDefault(); if (!busy) send(inputs); }} /></div>}
      </div>; })}</div>
    <p className="fine-print">{session ? `${externalTitle(session)}. ` : ""}{status}</p>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    {waiting && (open || !atOnce || Boolean(inputs[0]!.text.trim())) && <div className="button-row external-question-actions">
      {open && <button type="button" disabled={busy} onClick={open}>Open session</button>}
      {(!atOnce || Boolean(inputs[0]!.text.trim())) && <button type="button" className="primary" disabled={busy || !inputs.some(isAnswered)} title="A question you leave empty is skipped." onClick={() => send(inputs)}>{questions.length > 1 ? "Send answers" : "Send answer"}</button>}</div>}
  </section>;
}
