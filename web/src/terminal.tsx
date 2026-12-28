// The terminal at the bottom of the screen: who is doing what, line by line.
import { useEffect, useMemo, useRef, useState } from "react";
import { logOf } from "../../shared/log.ts";
import { useOffice } from "./api.ts";
import { colorOf, nameOf } from "./parts.tsx";

export function Terminal() {
  const { c, open, now } = useOffice();
  const lines = useMemo(() => logOf(c), [c]);
  const working = c.runs.filter((r) => r.status === "working");
  const busy = working.length > 0;
  const [shown, setShown] = useState(busy);
  const [following, setFollowing] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  // It opens by itself when someone starts to work, and stays the way you leave it after that.
  useEffect(() => { if (busy) setShown(true); }, [busy]);
  // New lines stay in view, unless you scrolled up to read something older.
  useEffect(() => { if (following && box.current) box.current.scrollTop = box.current.scrollHeight; }, [lines, following, shown]);
  if (!lines.length) return null;
  const last = lines.at(-1)!;
  const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: c.timezone });
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: c.timezone, day: "numeric", month: "short" });
  const tag = (id: string) => <b style={{ color: id === "you" ? "var(--ink)" : colorOf(c.employees.find((e) => e.id === id)) }}>[{nameOf(c, id)}]</b>;
  return (
    <section className={`terminal ${shown ? "" : "closed"}`} aria-label="What everyone is doing">
      <button className="bar" aria-expanded={shown} onClick={() => { setShown(!shown); setFollowing(true); }}>
        <i className={busy ? "on" : ""} />
        <span>{busy ? `${working.map((r) => nameOf(c, r.employee)).filter((n, i, all) => all.indexOf(n) === i).join(", ")} working` : "Everyone is free"}</span>
        {!shown && <span className="lastline">{tag(last.who)} {last.text}</span>}
        <span className="toggle">{shown ? "Hide" : "Show"}</span>
      </button>
      {shown && <div className="lines" ref={box} role="log" tabIndex={0} aria-label="Activity"
        onScroll={(e) => { const el = e.currentTarget; setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < 30); }}>
        {lines.map((l, i) => {
          const date = day(l.at);
          return (
            <div key={i}>
              {(i === 0 ? date !== day(now.toISOString()) : date !== day(lines[i - 1].at)) && <p className="date">{date}</p>}
              <button className={`line ${l.tone ?? ""}`} onClick={() => open(l.open)}><time>{clock(l.at)}</time><span>{tag(l.who)} {l.text}</span></button>
            </div>
          );
        })}
        {busy && <p className="cursor" aria-hidden="true" />}
      </div>}
      {shown && !following && <button className="btn main latest" onClick={() => setFollowing(true)}>Go to the latest</button>}
    </section>
  );
}
