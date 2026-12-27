import { ULTRACODE_CLAUDE_CODE_VERSION, type ModelInfo } from "@moguri-dev/sdk";

/** The per-chat Ultracode switch (D125). Shown only for models that accept it, which is every Claude Agent model. */
export function UltracodeControl({ model, on, disabled, change }: { model: Pick<ModelInfo, "ultracode"> | undefined; on: boolean; disabled: boolean; change: (on: boolean) => void }) {
  if (!model?.ultracode) return null;
  return <><label className="check-setting model-ultracode"><input type="checkbox" role="switch" aria-label="Ultracode" checked={on} disabled={disabled}
    onChange={(event) => change(event.target.checked)} />Ultracode</label>
    <p className="fine-print">Claude Code plans and runs many subagents for each substantial request in this chat. It reaches your plan limit sooner, and needs Claude Code {ULTRACODE_CLAUDE_CODE_VERSION.join(".")} or later.</p></>;
}
