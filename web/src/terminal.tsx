// The terminal at the bottom of the screen: who is doing what, line by line.
import { region, tr } from "../../shared/language.ts";
import { useEffect, useMemo, useRef, useState } from "react";
import { logOf } from "../../shared/log.ts";
import { atWork, headline, toRead } from "../../shared/model.ts";
import { useOffice } from "./api.ts";
import { colorOf, Face, Icon, nameOf } from "./parts.tsx";

/** Stops one piece of work or all of it. With only one there is nothing to choose. */
function Stop() {
  const { c, act, now } = useOffice();
  const [shown, show] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const runs = [...c.runs.filter((r) => r.status === "working"), ...c.runs.filter((r) => r.status === "next")];
  const planning = c.plans.find((p) => p.status === "working");
  const many = runs.length + (planning ? 1 : 0) > 1;
  useEffect(() => { if (!many) show(false); }, [many]);
  useEffect(() => {
    if (!shown) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) show(false); }, key = (e: KeyboardEvent) => { if (e.key === "Escape") show(false); };
    addEventListener("pointerdown", out); addEventListener("keydown", key);
    return () => { removeEventListener("pointerdown", out); removeEventListener("keydown", key); };
  }, [shown]);
  if (!runs.length && !planning) return null;
  const minutes = (iso: string) => Math.max(1, Math.round((+now - +new Date(iso)) / 60_000));
  return (
    <div className="stopper" ref={box}>
      <button className="btn iconed" aria-expanded={many ? shown : undefined} title={many ? tr`Choose what to stop` : planning ? tr`Stop writing the plan` : tr`Stop “${runs[0].title}”`} onClick={() => (many ? show(!shown) : planning ? act({ type: "planStop", plan: planning.id }) : act({ type: "stop", run: runs[0].id }))}><Icon name="stop" size={14} /> {tr`Stop${many && ` (${runs.length + (planning ? 1 : 0)})`}`}</button>
      {shown && <div className="stoplist" role="group" aria-label={tr`Choose what to stop`}>
        <ul>{planning && <li><Face e={c.employees.find((e) => e.id === planning.by)} size={30} /><span><b>{tr`Writing the plan`}</b><small>{nameOf(c, planning.by)}</small></span><button className="btn" aria-label={tr`Stop writing the plan`} onClick={() => act({ type: "planStop", plan: planning.id })}>{tr`Stop`}</button></li>}{runs.map((r) => (
          <li key={r.id}><Face e={c.employees.find((e) => e.id === atWork(r))} size={30} /><span><b>{r.title}</b><small>{nameOf(c, atWork(r))}, {r.status === "next" ? tr`waiting in line` : tr`working for ${minutes(r.startedAt ?? r.createdAt)} min`}</small></span>
            <button className="btn" aria-label={tr`Stop ${r.title}, ${nameOf(c, atWork(r))}`} onClick={() => act({ type: "stop", run: r.id })}>{tr`Stop`}</button></li>
        ))}</ul>
        <button className="btn main" onClick={async () => { await act({ type: "stop", run: "all" }); show(false); }}>{tr`Stop everything`}</button>
      </div>}
    </div>
  );
}

export function Terminal() {
  const { c, open, now } = useOffice();
  const lines = useMemo(() => logOf(c), [c]);
  const working = c.runs.filter((r) => r.status === "working");
  const planning = c.plans.find((p) => p.status === "working");
  const busy = working.length > 0 || !!planning;
  const [shown, setShown] = useState(busy);
  const [following, setFollowing] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  // It opens by itself when someone starts to work, and stays the way you leave it after that.
  useEffect(() => { if (busy) setShown(true); }, [busy]);
  // A plan that waits for a yes needs the room.
  const deciding = !busy && c.plans.some((p) => p.status === "ready");
  useEffect(() => { if (deciding) setShown(false); }, [deciding]);
  // New lines stay in view, unless you scrolled up to read something older.
  useEffect(() => { if (following && box.current) box.current.scrollTop = box.current.scrollHeight; }, [lines, following, shown]);
  const news = toRead(c);
  if (!lines.length) return null;
  const last = lines.at(-1)!;
  const clock = (iso: string) => new Date(iso).toLocaleTimeString(region(), { timeZone: c.timezone });
  const day = (iso: string) => new Date(iso).toLocaleDateString(region(), { timeZone: c.timezone, day: "numeric", month: "short" });
  const tag = (id: string) => <b style={{ color: id === "you" ? "var(--ink)" : colorOf(c.employees.find((e) => e.id === id)) }}>[{nameOf(c, id)}]</b>;
  return (
    <section className={`terminal ${shown ? "" : "closed"}`} aria-label={tr`What everyone is doing`}>
      <div className="barline"><button className={`bar ${!busy && news.length ? "finished" : ""}`} aria-expanded={shown} onClick={() => { setShown(!shown); setFollowing(true); }}>
        {!busy && news.length ? <Icon name="check" size={16} /> : <i className={busy ? "on" : ""} />}
        <span>{busy ? tr`${[...(planning ? [nameOf(c, planning.by)] : []), ...working.map((r) => nameOf(c, atWork(r)))].filter((n, i, all) => all.indexOf(n) === i).join(", ")} working` : news.length ? tr`Finished. ${news.length === 1 ? headline(news[0]) : tr`${news.length} results`} in your inbox` : tr`Everyone is free`}</span>
        {!shown && <span className="lastline">{tag(last.who)} {last.text}</span>}
        <span className="toggle">{shown ? tr`Hide` : tr`Show`}</span>
      </button><Stop /></div>
      {shown && <div className="lines" ref={box} role="log" tabIndex={0} aria-label={tr`Activity`}
        onScroll={(e) => { const el = e.currentTarget; setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < 30); }}>
        {lines.map((l, i) => {
          const date = day(l.at);
          return (
            <div key={i}>
              {(i === 0 ? date !== day(now.toISOString()) : date !== day(lines[i - 1].at)) && <p className="date">{date}</p>}
              <button className={`line ${l.tone ?? ""}`} onClick={() => open(l.open)}><time>{clock(l.at)}</time><span>{tag(l.who)} {l.tone === "good" && <Icon name="check" size={14} />}{l.text}</span></button>
            </div>
          );
        })}
        {busy && <p className="cursor" aria-hidden="true" />}
      </div>}
      {shown && !following && <button className="btn main latest" onClick={() => setFollowing(true)}>{tr`Go to the latest`}</button>}
    </section>
  );
}
