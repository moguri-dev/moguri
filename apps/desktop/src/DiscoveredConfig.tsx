import { Alert } from "./Alert.tsx";
import { useEffect, useState } from "react";
import type { DiscoveredConfig as Config, MoguriSdk } from "@moguri-dev/sdk";

const PROVIDERS: Record<Config["provider"], string> = { neutral: "Shared", moguri: "Moguri", agents: ".agents", github: "GitHub", claude: "Claude", codex: "Codex", cursor: "Cursor" };
const KINDS: Record<Config["kind"], string> = { instructions: "Instructions", mcp: "MCP servers", skills: "Skills", commands: "Commands" };
const SCOPES: Record<Config["scope"], string> = { global: "your home folder", workspace: "the workspace folder", repository: "this repository" };

/** One line per file or folder: what it is, where it was found and whether Moguri adds it to the model's context itself. */
export function describeConfig(config: Config): string {
  const source = `${PROVIDERS[config.provider]} ${KINDS[config.kind].toLowerCase()} in ${SCOPES[config.scope]}`;
  return config.kind !== "instructions" ? source : `${source}, ${config.applied ? "added to the model's context" : "listed for the model, read by its own tool"}`;
}

/**
 * Project settings: the agent configuration found on disk for this project (SDK D99), strongest first. Read-only: it shows
 * what `.moguri`, `.agents`, `.github`, `.claude`, `.codex`, `.cursor`, AGENTS.md and mcp.json contribute, and in which order.
 */
export function DiscoveredConfig({ sdk, projectId }: { sdk: MoguriSdk; projectId: string }) {
  const [configs, setConfigs] = useState<Config[] | null>(null), [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    setConfigs(null); setError("");
    sdk.repositoryTrust.config(projectId).then((result) => { if (current) setConfigs(result.configs); },
      (failure: unknown) => { if (current) setError(failure instanceof Error ? failure.message : "The agent configuration couldn't be read."); });
    return () => { current = false; };
  }, [sdk, projectId]);
  if (error) return <Alert as="p" role="alert" className="inline-error">{error}</Alert>;
  if (!configs) return <p className="fine-print" role="status">Looking for agent configuration…</p>;
  if (!configs.length) return <p className="fine-print">No agent configuration found. Moguri looks for AGENTS.md, mcp.json and the .moguri, .agents, .github, .claude, .codex and .cursor folders.</p>;
  return <>
    <p className="fine-print">Strongest first. Shared files such as AGENTS.md and mcp.json win; then the format of the model's own tool; then .moguri; then the rest.</p>
    <ol className="setting-list discovered-config" aria-label="Agent configuration found">{configs.map((config) =>
      <li key={`${config.scope}:${config.path}`}><span className="path">{config.path}</span><small>{describeConfig(config)}</small></li>)}</ol>
  </>;
}
