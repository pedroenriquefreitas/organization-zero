// Shows when something lands in the inbox, wherever the person is in the app.
import { useEffect, useRef, useState } from "react";
import { headline, inbox, toRead, type Company, type Run } from "../../shared/model.ts";
import { useOffice } from "./api.ts";
import { Face, Icon, nameOf } from "./parts.tsx";
import { waitingFor } from "./run.tsx";

const landed = (c: Company) => [...toRead(c), ...inbox(c).flatMap((i) => (i.run ? [i.run] : []))];
/** The work that arrived in the last seconds. What was already there when the page opened doesn't count. */
export function useArrivals(c: Company, open: (view: string) => void): Run[] {
  const seen = useRef<Set<string>>(undefined);
  const [fresh, setFresh] = useState<Run[]>([]);
  useEffect(() => {
    const now = landed(c), key = (r: Run) => `${r.id} ${r.status} ${r.waiting?.at ?? ""}`;
    const came = seen.current ? now.filter((r) => !seen.current!.has(key(r))) : [];
    seen.current = new Set([...(seen.current ?? []), ...now.map(key)]);
    if (came.length && document.hidden && typeof Notification !== "undefined" && Notification.permission === "granted") {
      const r = came[0], note = new Notification(r.status === "waiting" ? waitingFor(c, r) : r.status === "failed" ? `${nameOf(c, r.employee)} couldn’t finish` : `${nameOf(c, r.employee)} finished`, { body: headline(r), tag: r.id });
      note.onclick = () => { focus(); open(`inbox/${r.id}`); note.close(); };
    }
    if (came.length && came.length < 4) setFresh((old) => [...came, ...old.filter((r) => !came.some((x) => x.id === r.id))].slice(0, 3));
  }, [c]);
  // A question before the last part waits only a few minutes, so whoever looks elsewhere hears of it.
  const asked = useRef<string>(undefined), asking = inbox(c).find((i) => i.line), ask = asking ? `${asking.id} ${asking.at}` : "";
  useEffect(() => {
    const first = asked.current === undefined;
    asked.current = ask;
    if (first || !ask || !document.hidden || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const note = new Notification(`${nameOf(c, asking!.plan!.by)} has a question before the last part`, { body: asking!.line!.gaps!.asks![0].ask, tag: ask });
    note.onclick = () => { focus(); open(`inbox/${asking!.id}`); note.close(); };
  }, [ask]);
  useEffect(() => { if (!fresh.length) return; const t = setTimeout(() => setFresh([]), 9000); return () => clearTimeout(t); }, [fresh]);
  // Whatever was opened or answered in the meantime goes away at once.
  return fresh.flatMap((r) => landed(c).find((x) => x.id === r.id) ?? []);
}

export function Arrivals({ runs }: { runs: Run[] }) {
  const { c, open, act } = useOffice();
  return (
    <div className="landed" role="status">{runs.map((r) => (
      <button key={r.id} onClick={() => { open(`inbox/${r.id}`); if (r.unread) act({ type: "read", run: r.id }); }}>
        <span className="pic"><Face e={c.employees.find((e) => e.id === r.employee)} size={40} /><i className={r.status === "done" ? "ok" : ""}><Icon name={r.status === "done" ? "check" : "mail"} size={13} /></i></span>
        <span><b>{r.status === "done" ? `${nameOf(c, r.employee)} finished` : r.status === "failed" ? `${nameOf(c, r.employee)} couldn’t finish` : waitingFor(c, r)}</b><small>{headline(r)}</small></span>
        <em>{r.status === "done" ? "Read it" : r.status === "failed" ? "See why" : "Open"}</em>
      </button>
    ))}</div>
  );
}
