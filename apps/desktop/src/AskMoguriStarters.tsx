import { askMoguriStarters } from "./ask-moguri.ts";

export function AskMoguriStarters({ choose }: { choose: (prompt: string) => void }) {
  return <div className="ask-starters">{askMoguriStarters.map((group) =>
    <section key={group.title} className="ask-starter-group" aria-label={group.title}><h3>{group.title}</h3>
      <div className="ask-starter-list">{group.starters.map((starter) =>
        <button key={starter.label} type="button" className="ask-starter" title={starter.prompt} aria-label={`Draft prompt: ${starter.label}`} onClick={() => choose(starter.prompt)}>{starter.label}</button>)}</div>
    </section>)}
  </div>;
}
