import type { Attachment, EventInput, PublicMessage, ToolCall } from "@moguri-dev/sdk";
import { factoryControls } from "@moguri-dev/sdk/testing";

export interface LargeChat { id: string; title: string; kind: "prose" | "tools" | "images"; draft: string; lastText: string }

const MODEL = "generated-large-chat";
const prose = (chat: string, turn: number) => `### Generated step ${turn} of ${chat}

The generated **review** covers \`src/module-${turn}.ts\` and [its notes](https://example.com/${turn}). It keeps _every_ retained detail.

1. Read the generated configuration
2. Compare the retained output with commit \`abc${String(turn).padStart(4, "0")}\`
3. Report the difference

| File | Change | Result |
| --- | --- | --- |
${Array.from({ length: 6 }, (_, row) => `| \`module-${turn}-${row}.ts\` | ${row * 7 + turn} lines | generated |`).join("\n")}

\`\`\`ts
${Array.from({ length: 14 }, (_, line) => `export const generated${line} = (value: number) => value * ${line + turn};`).join("\n")}
\`\`\`
`;

/** Retained histories that are expensive to show: long Markdown answers, many tool calls, or images. Generated data only. */
export function generatedLargeChats(projectId: string, images: readonly Attachment[], contextDigest: string, count = 6): { chats: LargeChat[]; events: EventInput[] } {
  const kinds = ["prose", "tools", "images"] as const, events: EventInput[] = [];
  const chats = Array.from({ length: count }, (_, index): LargeChat => {
    const id = `generated-large-chat-${index}`, title = `Generated large chat ${index}`;
    return { id, title, kind: kinds[index % kinds.length]!, draft: `Generated unsent draft of chat ${index}.`, lastText: `Generated final answer of chat ${index}.` };
  });
  const controls = factoryControls();
  let clock = Date.UTC(2026, 0, 1);
  const tick = () => new Date(clock += 1000).toISOString();
  for (const chat of chats) {
    const scope = { profile_id: "default", project_id: projectId, session_id: chat.id };
    const turns = chat.kind === "tools" ? 80 : 220, tools = chat.kind === "tools" ? 12 : 1;
    events.push({ ...scope, event_type: "session.created", payload: { title: chat.title, titleSource: "user", controls } });
    for (let turn = 0; turn < turns; turn++) {
      const owner = { ...scope, turn_id: `${chat.id}-turn-${turn}` };
      events.push({ ...owner, event_type: "turn.started", payload: { controls, policyRevision: 0, item: {
        id: `${chat.id}-prompt-${turn}`, text: `Generated request ${turn} in ${chat.title}: check the retained module and explain it.`,
        attachments: chat.kind === "images" && turn % 4 === 3 ? [images[turn % images.length]!] : [], delivery: "queue" } } });
      const answer = (step: number, text: string, toolCalls: ToolCall[]) => {
        const stepId = `${chat.id}-step-${turn}-${step}`, model = { modelId: MODEL, providerId: "generated", apiModelId: MODEL };
        const message: PublicMessage = { id: stepId, turnId: owner.turn_id, role: "assistant", text, timestamp: tick(), ...(toolCalls.length ? { toolCalls } : {}) };
        events.push({ ...owner, step_id: stepId, event_type: "model.started", payload: model }, { ...owner, step_id: stepId, event_type: "model.completed", payload: {
          message, contextDigest, usage: { ...model, stepId, role: "solver", inputTokens: 900, outputTokens: 300, cacheReadTokens: 0, totalTokens: 1200,
            estimatedUsd: null, providerReportedUsd: null, billedUsd: null, requestMs: 1200, quality: "provider-reported", outcome: toolCalls.length ? "toolUse" : "stop" } } });
        for (const call of toolCalls) events.push({ ...owner, step_id: stepId, event_type: "tool.started", payload: { call } },
          { ...owner, step_id: stepId, event_type: "tool.completed", payload: { call, outcome: "completed", isError: false, text: "Generated retained tool output line.\n".repeat(60) } });
      };
      answer(0, `Reading generated module ${turn}.`, Array.from({ length: tools }, (_, tool) => ({ id: `${chat.id}-call-${turn}-${tool}`, name: "read_file", arguments: { path: `src/module-${turn}-${tool}.ts` } })));
      answer(1, `${prose(chat.title, turn)}${turn === turns - 1 ? `\n${chat.lastText}` : ""}`, []);
      events.push({ ...owner, event_type: "turn.finished", payload: { outcome: "completed", diagnostic: null } });
    }
    events.push({ ...scope, event_type: "draft.saved", payload: { text: chat.draft, attachments: [] } });
  }
  return { chats, events };
}
