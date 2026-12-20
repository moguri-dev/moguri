/** Turns `tmux capture-pane -e` output into a page that draws the terminal's own characters and colours. */
const basic = ["#1b1b1f", "#e5707a", "#7fd1a0", "#e8c56b", "#8fb0f0", "#c3a3ef", "#7cc9d6", "#d9d9de", "#6c6c75", "#f08d95", "#9be0b6", "#f2d68b", "#aec6f7", "#d6bef7", "#9ddbe5", "#ffffff"];
const indexed = (value: number) => {
  if (value < 16) return basic[value]!;
  if (value >= 232) { const grey = 8 + (value - 232) * 10; return `rgb(${grey},${grey},${grey})`; }
  const step = (part: number) => part ? 55 + part * 40 : 0, cube = value - 16;
  return `rgb(${step(Math.floor(cube / 36))},${step(Math.floor(cube / 6) % 6)},${step(cube % 6)})`;
};
const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

export function terminalPage(ansi: string, columns: number, rows: number): string {
  let color = "", background = "", bold = false, dim = false, reverse = false;
  const lines = ansi.replace(/\n$/, "").split("\n").slice(0, rows).map((line) => line.split(/(\u001b\[[0-9;:]*m)/).map((part) => {
    const codes = /^\u001b\[([0-9;:]*)m$/.exec(part);
    if (!codes) {
      const [front, back] = reverse ? [background || "#111115", color || "#d9d9de"] : [color, background];
      return part && `<span style="${front ? `color:${front};` : ""}${back ? `background:${back};` : ""}${bold ? "font-weight:700;" : ""}${dim ? "opacity:.65;" : ""}">${escape(part)}</span>`;
    }
    const values = codes[1]!.split(/[;:]/).map(Number);
    for (let index = 0; index < values.length; index++) {
      const value = values[index]!;
      if (value === 0) { color = ""; background = ""; bold = dim = reverse = false; }
      else if (value === 1) bold = true; else if (value === 2) dim = true; else if (value === 22) bold = dim = false;
      else if (value === 7) reverse = true; else if (value === 27) reverse = false;
      else if (value === 39) color = ""; else if (value === 49) background = "";
      else if (value === 38 || value === 48) {
        const chosen = values[index + 1] === 2 ? `rgb(${values.slice(index + 2, index + 5).join(",")})` : indexed(values[index + 2]!);
        index += values[index + 1] === 2 ? 4 : 2;
        if (value === 38) color = chosen; else background = chosen;
      } else if (value >= 30 && value <= 37) color = basic[value - 30]!; else if (value >= 90 && value <= 97) color = basic[value - 82]!;
      else if (value >= 40 && value <= 47) background = basic[value - 40]!; else if (value >= 100 && value <= 107) background = basic[value - 92]!;
    }
    return "";
  }).join(""));
  return `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#111115}pre{margin:0;padding:14px 16px;width:${columns}ch;color:#d9d9de;background:#111115;font:14px/18px Menlo,monospace}pre>div{height:18px;white-space:pre}span{display:inline-block;height:18px}</style><pre>${lines.map((line) => `<div>${line}</div>`).join("")}</pre>`;
}
