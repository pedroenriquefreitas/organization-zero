// The menu that switches between companies.
import { tr } from "../../shared/language.ts";
import { useEffect, useRef, useState } from "react";
import type { Home } from "./api.ts";
import { Face, Icon } from "./parts.tsx";

const Faces = ({ team }: { team: Home["companies"][number]["team"] }) => <span className="stack">{team.slice(0, 3).map((e, i) => <Face key={i} e={e} size={24} />)}</span>;

export function Picker({ home, id, name, onPick }: { home: Home; id: string; name: string; onPick: (id: string) => void }) {
  const [shown, setShown] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!shown) return;
    box.current?.querySelector<HTMLElement>("[aria-current=true]")?.focus();
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setShown(false); };
    addEventListener("pointerdown", outside);
    return () => removeEventListener("pointerdown", outside);
  }, [shown]);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { setShown(false); button.current?.focus(); }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...box.current!.querySelectorAll<HTMLElement>(".menu button")];
    items.at((items.indexOf(document.activeElement as HTMLElement) + (e.key === "ArrowDown" ? 1 : -1)) % items.length)?.focus();
  };
  const pick = (x: string) => { setShown(false); onPick(x); };
  return (
    <div className="picker" ref={box} onKeyDown={keys}>
      <button ref={button} className="current" aria-expanded={shown} aria-label={tr`Company: ${name}. Change`} onClick={() => setShown(!shown)}>
        <Faces team={home.companies.find((x) => x.id === id)?.team ?? []} /><b>{name}</b><Icon name="down" />
      </button>
      {shown && <div className="menu">
        <p>{tr`Your companies`}</p>
        {home.companies.map((x) => (
          <button key={x.id} aria-current={x.id === id} onClick={() => pick(x.id)}><Faces team={x.team} /><span><b>{x.id === id ? name : x.name}</b><small>{x.team.length} {x.team.length === 1 ? "employee" : "employees"}</small></span>{x.id === id && <Icon name="check" />}</button>
        ))}
        <hr />
        <button onClick={() => pick("new")}><span className="add-company"><Icon name="plus" /></span><b>{tr`Create a company`}</b></button>
      </div>}
    </div>
  );
}
