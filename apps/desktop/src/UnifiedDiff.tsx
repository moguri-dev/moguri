type DiffLineKind = "meta" | "hunk" | "add" | "remove" | "context";

const lineKind = (line: string): DiffLineKind =>
  /^(?:diff |index |--- |\+\+\+ |new file|deleted file|similarity |rename |old mode|new mode|Binary files)/.test(line) ? "meta" :
    line.startsWith("@@") ? "hunk" : line.startsWith("+") ? "add" : line.startsWith("-") ? "remove" : "context";

/** Exact unified-diff text with a role per line. The +/- prefixes stay in the text, so color never carries the meaning alone. */
export function UnifiedDiff({ text, label }: { text: string; label: string }) {
  const lines = text.replace(/\n$/, "").split("\n");
  return <pre className="unified-diff" tabIndex={0} role="region" aria-label={label}>
    {lines.map((line, index) => <span key={index} className="diff-line" data-kind={lineKind(line)}>{line}{index < lines.length - 1 ? "\n" : ""}</span>)}
  </pre>;
}
export interface FileDiff { path: string; text: string; added: number; removed: number }
/** Splits a multi-file `git diff` into one entry per file, keeping each file's exact text. */
export function splitFileDiffs(text: string): FileDiff[] {
  const files: FileDiff[] = [];
  for (const chunk of text.replace(/\n$/, "").split(/^(?=diff --git )/m)) {
    if (!chunk.trim()) continue;
    const header = /^diff --git a\/(.+?) b\/(.+)$/m.exec(chunk), renamed = /^\+\+\+ b\/(.+)$/m.exec(chunk);
    const lines = chunk.split("\n");
    files.push({ path: renamed?.[1] ?? header?.[2] ?? header?.[1] ?? "Changes", text: chunk.replace(/\n$/, ""),
      added: lines.filter((line) => line.startsWith("+") && !line.startsWith("+++")).length,
      removed: lines.filter((line) => line.startsWith("-") && !line.startsWith("---")).length });
  }
  return files;
}
/** One collapsible section per changed file; small change sets start expanded. */
export function FileDiffs({ text, label }: { text: string; label: string }) {
  const files = splitFileDiffs(text);
  return <div className="file-diffs" role="region" aria-label={label}>
    {files.map((file) => <details key={file.path} className="file-diff" open={files.length <= 5}>
      <summary><span className="file-diff-path" title={file.path}>{file.path}</span><span className="file-diff-counts" aria-label={`${file.added} added, ${file.removed} removed lines`}>
        <span className="diff-added">+{file.added}</span> <span className="diff-removed">-{file.removed}</span></span></summary>
      <UnifiedDiff text={file.text} label={`Diff of ${file.path}`} />
    </details>)}
  </div>;
}
