import { useEffect, useRef, useState } from "react";
import type { ModelAdviceSource, MoguriSdk, QuestionDraft, UserQuestion } from "@moguri-dev/sdk";
import { Icon } from "./Icon.tsx";
import { Alert } from "./Alert.tsx";

// Models sometimes offer "Other" as a choice; the card always has its own Other field.
const offeredChoices = (question: UserQuestion) => question.choices.filter((choice) => !["other", "other, please specify"].includes(choice.trim().toLowerCase()));
/** The questions answered together with `question`, in the order the model asked them. */
export const questionBatch = (questions: readonly UserQuestion[], question: UserQuestion): UserQuestion[] =>
  question.batch ? questions.filter((entry) => entry.batch?.id === question.batch!.id).sort((a, b) => a.batch!.index - b.batch!.index) : [question];

export function QuestionCard({ sdk, question, questions, decisionPending = false, onDirty }: { sdk: MoguriSdk; question: UserQuestion; questions?: readonly UserQuestion[]; decisionPending?: boolean; onDirty?: (dirty: boolean) => void }) {
  if (question.batch) return <QuestionBatchCard sdk={sdk} questions={questionBatch(questions ?? [question], question)} decisionPending={decisionPending} onDirty={onDirty} />;
  return <SingleQuestionCard sdk={sdk} question={question} decisionPending={decisionPending} onDirty={onDirty} />;
}

function SingleQuestionCard({ sdk, question, decisionPending, onDirty }: { sdk: MoguriSdk; question: UserQuestion; decisionPending: boolean; onDirty?: (dirty: boolean) => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [text, setText] = useState("");
  const pending = useRef(false);
  const choices = offeredChoices(question);
  const dirty = Boolean(text);
  useEffect(() => { onDirty?.(dirty); return () => onDirty?.(false); }, [dirty, onDirty]);
  useEffect(() => {
    const unsaved = (event: BeforeUnloadEvent) => { if (text && question.status === "open") { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", unsaved); return () => window.removeEventListener("beforeunload", unsaved);
  }, [text, question.status]);
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    // 1-8 picks an offered answer from inside this card, or from this session's composer while it is empty.
    const press = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || busy || question.status !== "open") return;
      const index = /^[1-8]$/.test(event.key) ? Number(event.key) - 1 : -1, target = event.target instanceof Element ? event.target : null;
      if (index < 0 || index >= choices.length || !target) return;
      const editable = Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
      const composer = target.closest<HTMLElement>("[data-composer-session]")?.dataset.composerSession === question.sessionId && target instanceof HTMLTextAreaElement && !target.value;
      if (!(card.current?.contains(target) ? !editable : composer)) return;
      event.preventDefault(); void answer(choices[index]!);
    };
    window.addEventListener("keydown", press); return () => window.removeEventListener("keydown", press);
  });
  const answer = async (value: string | null, custom = false) => {
    if (pending.current) return;
    pending.current = true;
    setError(""); setBusy(true);
    try {
      if (value === null) await sdk.questions.skip(question.id, question.revision);
      else if (custom) await sdk.questions.answerOther(question.id, value, question.revision); else await sdk.questions.answer(question.id, value, question.revision);
      setText("");
    }
    catch (error) { setError(error instanceof Error ? error.message : "The question changed. Review the actual pending question; no answer was invented."); }
    finally { pending.current = false; setBusy(false); }
  };
  return <section ref={card} className="user-question" aria-label="User question" aria-busy={busy} tabIndex={0}>
    <header className="user-question-header"><h2><Icon name="Question" />Your answer is needed</h2>
      <button type="button" className="quiet user-question-skip" disabled={busy} title="Skip without answering. The agent continues with its best judgment; skipping grants nothing." onClick={() => void answer(null)}>Skip</button></header>
    {decisionPending && <p className="fine-print" role="status">A separately metered decision provider is evaluating this exact user-delegated technical choice. You can override it now. Your real answer wins; automated advice is never recorded as you.</p>}
    <div className="question-context" role="group" aria-label="Question and model advice" tabIndex={0}><p className="question-text">{question.question}</p>
      {question.recommendation && <ModelAdvice source={question.recommendation} text={question.recommendation.reason} choice={question.recommendation.choice} />}</div>
    {choices.length > 0 && <ul className="question-choices" aria-label="Offered answers">{choices.map((choice, index) => <li key={choice}>
      <button type="button" disabled={busy} aria-keyshortcuts={String(index + 1)} title={`Press ${index + 1} to choose`} onClick={() => void answer(choice)}>
        <kbd className="question-choice-key" aria-hidden="true">{index + 1}</kbd><span>{choice}</span></button>
    </li>)}</ul>}
    <form className="question-other" onSubmit={(event) => {
      event.preventDefault(); event.stopPropagation();
      if (text.trim() && !busy) void answer(text, true);
    }}>
      <textarea id={`other-text-${question.id}`} rows={1} value={text} maxLength={32768} readOnly={busy} aria-label="Other answer" placeholder="Other, specify..."
        aria-describedby={`other-help-${question.id}`} title="Enter sends Other; Shift+Enter adds a line. Answers are not permissions. Never enter credentials."
        onChange={(event) => setText(event.target.value)} onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229 || event.shiftKey || event.altKey) return;
          event.preventDefault(); event.stopPropagation();
          if (!event.ctrlKey && !event.metaKey) event.currentTarget.form?.requestSubmit();
        }} />
    </form>
    <p id={`other-help-${question.id}`} className="sr-only">Enter sends Other; Shift+Enter adds a line. Answers are not tool or Git permissions. Never enter credentials; use connection settings.</p>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </section>;
}

const draftLabel = (question: UserQuestion, draft: QuestionDraft | null | undefined) => question.status !== "open" ?
  question.answer?.skipped ? "Skipped" : question.answer?.text ?? "Not answered" : !draft ? null : "skipped" in draft ? "Skipped" : draft.text;

function QuestionBatchCard({ sdk, questions, decisionPending, onDirty }: { sdk: MoguriSdk; questions: UserQuestion[]; decisionPending: boolean; onDirty?: (dirty: boolean) => void }) {
  const batchId = questions[0]!.batch!.id, open = questions.filter((question) => question.status === "open"), review = questions.length;
  const [drafts, setDrafts] = useState<Record<string, QuestionDraft | null>>(() => Object.fromEntries(questions.map((question) => [question.id, question.draft ?? null])));
  // Starts at the first unanswered question, or at the review when another client already chose every answer.
  const [step, setStep] = useState(() => { const index = questions.findIndex((question) => question.status === "open" && !question.draft); return index < 0 ? review : index; });
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [unsaved, setUnsaved] = useState(false);
  const revisions = useRef(new Map(questions.map((question) => [question.id, question.draftRevision ?? 0])));
  const latest = useRef(drafts); latest.current = drafts;
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>()), saves = useRef(new Map<string, Promise<void>>()), dirty = useRef(new Set<string>());
  const card = useRef<HTMLElement>(null), body = useRef<HTMLDivElement>(null), moved = useRef(false), sending = useRef(false);
  const ready = open.every((question) => drafts[question.id]);
  const markDirty = () => { const value = dirty.current.size > 0; setUnsaved(value); onDirty?.(value); };
  useEffect(() => () => onDirty?.(false), [onDirty]);
  // Adopt answers another client saved, unless this card still has its own unsaved change for that question.
  const savedRevisions = questions.map((question) => `${question.id}:${question.draftRevision ?? 0}`).join();
  useEffect(() => {
    for (const question of questions) {
      const revision = question.draftRevision ?? 0;
      if (revision <= (revisions.current.get(question.id) ?? 0) || dirty.current.has(question.id)) continue;
      revisions.current.set(question.id, revision);
      setDrafts((current) => ({ ...current, [question.id]: question.draft ?? null }));
    }
  }, [savedRevisions]);
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => { if (dirty.current.size) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", unload); return () => window.removeEventListener("beforeunload", unload);
  }, []);
  useEffect(() => () => {
    // Save typing that is still debounced when the card closes; the service refuses it if the batch was already sent.
    for (const [id, timer] of timers.current) {
      clearTimeout(timer);
      const draft = latest.current[id];
      if (draft !== undefined) void sdk.questions.saveDraft(id, draft, revisions.current.get(id) ?? 0).catch((failure: unknown) =>
        console.error("An unsent answer was not saved:", failure instanceof Error ? failure.message : "unconfirmed save"));
    }
  }, [sdk]);
  useEffect(() => { if (moved.current) body.current?.focus(); moved.current = false; }, [step]);
  const go = (next: number) => { moved.current = true; setStep(Math.max(0, Math.min(review, next))); };
  const choose = (question: UserQuestion, draft: QuestionDraft | null, delay = 0) => {
    if (question.status !== "open" || busy) return;
    setDrafts((current) => ({ ...current, [question.id]: draft }));
    dirty.current.add(question.id); markDirty();
    clearTimeout(timers.current.get(question.id));
    timers.current.set(question.id, setTimeout(() => {
      timers.current.delete(question.id);
      const save = async () => {
        try {
          const result = await sdk.questions.saveDraft(question.id, draft, revisions.current.get(question.id) ?? 0);
          if (result.revision !== undefined) revisions.current.set(question.id, result.revision);
        } catch (failure) {
          if (sending.current) return;
          setError(failure instanceof Error ? failure.message : "This answer was not saved. Review the current answer; nothing was sent.");
          const current = sdk.getState().snapshot?.questions.find((entry) => entry.id === question.id);
          if (current) { revisions.current.set(question.id, current.draftRevision ?? 0); setDrafts((value) => ({ ...value, [question.id]: current.draft ?? null })); }
        } finally {
          if (!timers.current.has(question.id)) { dirty.current.delete(question.id); markDirty(); }
        }
      };
      saves.current.set(question.id, (saves.current.get(question.id) ?? Promise.resolve()).then(save));
    }, delay));
  };
  const send = async () => {
    if (!ready || sending.current) return;
    sending.current = true; setBusy(true); setError("");
    for (const timer of timers.current.values()) clearTimeout(timer);
    timers.current.clear();
    try {
      await sdk.questions.answerBatch(batchId, open.map((question) => {
        const draft = drafts[question.id]!;
        return "skipped" in draft ? { questionId: question.id, expectedRevision: question.revision, skip: true as const } :
          { questionId: question.id, expectedRevision: question.revision, text: draft.text, ...(draft.other ? { other: true as const } : {}) };
      }));
      dirty.current.clear(); markDirty();
    } catch (failure) {
      sending.current = false;
      setError(failure instanceof Error ? failure.message : "The questions changed. Review the current answers; nothing was sent.");
    } finally { setBusy(false); }
  };
  const current = step < review ? questions[step]! : null, choices = current ? offeredChoices(current) : [];
  const draft = current ? drafts[current.id] : null, otherText = draft && "text" in draft && draft.other ? draft.text : "";
  // Moves to the next unanswered question (wrapping to earlier ones), then to the review.
  const advance = () => {
    const pending = (index: number) => questions[index]!.status === "open" && !latest.current[questions[index]!.id];
    const after = questions.findIndex((_, index) => index > step && pending(index)), before = questions.findIndex((_, index) => index < step && pending(index));
    go(after >= 0 ? after : before >= 0 ? before : review);
  };
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || busy) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || !card.current?.contains(target)) return;
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey) { event.preventDefault(); void send(); return; }
      const editable = Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
      if (editable || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); go(step + (event.key === "ArrowLeft" ? -1 : 1)); return; }
      const index = /^[1-8]$/.test(event.key) ? Number(event.key) - 1 : -1;
      if (!current || index < 0 || index >= choices.length) return;
      event.preventDefault(); choose(current, { text: choices[index]! }); advance();
    };
    window.addEventListener("keydown", press); return () => window.removeEventListener("keydown", press);
  });
  const sendKeys = navigator.userAgent.includes("Mac") ? "⌘↵" : "Ctrl+↵";
  return <section ref={card} className="user-question question-batch" aria-label="User questions" aria-busy={busy} tabIndex={0}>
    <header className="user-question-header"><h2><Icon name="Question" />{current ? "Your answers are needed" : "Check your answers"}</h2>
      {current?.status === "open" && <button type="button" className="quiet user-question-skip" disabled={busy} title="Skip this question without answering. The agent continues with its best judgment; skipping grants nothing."
        onClick={() => { choose(current, { skipped: true }); advance(); }}>Skip</button>}</header>
    {decisionPending && <p className="fine-print" role="status">A separately metered decision provider is evaluating a user-delegated technical choice in these questions. You can still answer it. Your real answer wins; automated advice is never recorded as you.</p>}
    <div ref={body} className="question-batch-body" tabIndex={-1} role="group" aria-label={current ? `Question ${step + 1} of ${review}` : "Check your answers"}>
      {current ? <>
        <div className="question-context" role="group" aria-label="Question and model advice" tabIndex={0}><p className="question-text">{current.question}</p>
          {current.recommendation && <ModelAdvice source={current.recommendation} text={current.recommendation.reason} choice={current.recommendation.choice} />}</div>
        {current.status !== "open" ? <p className="fine-print" role="status">{current.answer?.actor === "decision-provider" ? `Answered by the decision provider: ${current.answer.text}` : `Already answered: ${draftLabel(current, null)}`}</p> : <>
          {choices.length > 0 && <ul className="question-choices" aria-label="Offered answers">{choices.map((choice, index) => <li key={choice}>
            <button type="button" disabled={busy} aria-pressed={Boolean(draft && "text" in draft && !draft.other && draft.text === choice)} aria-keyshortcuts={String(index + 1)} title={`Press ${index + 1} to choose`}
              onClick={() => { choose(current, { text: choice }); advance(); }}>
              <kbd className="question-choice-key" aria-hidden="true">{index + 1}</kbd><span>{choice}</span></button>
          </li>)}</ul>}
          <div className="question-other">
            <textarea key={current.id} rows={1} value={otherText} maxLength={32768} readOnly={busy} aria-label="Other answer" placeholder="Other, specify..."
              title="Enter moves to the next question; Shift+Enter adds a line. Answers are not permissions. Never enter credentials."
              onChange={(event) => choose(current, event.target.value.trim() ? { text: event.target.value, other: true } : null, 400)} onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229 || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
                event.preventDefault(); if (otherText.trim()) advance();
              }} />
          </div></>}
      </> : <ol className="question-review" aria-label="Your answers">{questions.map((question, index) => {
        const label = draftLabel(question, drafts[question.id]);
        return <li key={question.id}><button type="button" className="quiet" disabled={busy} onClick={() => go(index)} aria-label={`Edit answer ${index + 1}: ${question.question}`}>
          <span className="question-review-question">{question.question}</span>
          <span className={label ? "question-review-answer" : "question-review-answer missing"}>{label ?? "Not answered yet"}</span></button></li>;
      })}</ol>}
    </div>
    <footer className="question-batch-footer">
      <nav className="question-batch-nav" aria-label="Question navigation">
        <button type="button" className="quiet icon-button" disabled={busy || step === 0} aria-label="Previous question" onClick={() => go(step - 1)}><Icon name="ChevronLeft" /></button>
        <span aria-live="polite">{current ? `${step + 1} of ${review}` : "Review"}</span>
        <button type="button" className="quiet icon-button" disabled={busy || step === review} aria-label={step === review - 1 ? "Review answers" : "Next question"} onClick={() => go(step + 1)}><Icon name="ChevronRight" /></button>
      </nav>
      {unsaved && <span className="fine-print" role="status">Saving...</span>}
      <button type="button" className="primary question-batch-send" disabled={busy || !ready} title={ready ? `Send every answer together (${sendKeys})` : "Answer or skip every question first."}
        onClick={() => void send()}>Send <kbd aria-hidden="true">{sendKeys}</kbd></button>
    </footer>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </section>;
}

export function ModelAdvice({ source, text, choice }: { source: ModelAdviceSource; text: string; choice?: string }) {
  return <div className="model-advice" role="note" aria-label="Model advice">
    <p><strong>{choice ? `Model recommends: ${choice}` : "Current solver recommendation"}</strong></p>
    <p>{text}</p>
    <p className="fine-print">From {source.modelId}. Untrusted model advice, not a user answer or permission. You still decide.</p>
  </div>;
}
