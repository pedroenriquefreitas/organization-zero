// Plays a recorded day. Nothing here talks to an agent, so visitors cost nothing.
import { useEffect, useMemo, useState } from "react";
import { readCompany, type Files } from "../../shared/model.ts";
import type { Change, Office } from "./api.ts";
import { Shell } from "./main.tsx";

const LONGEST = 2500; // Quiet moments are shortened to this many milliseconds.

export function Replay({ data, practice }: { data: Change[]; practice: boolean }) {
  // The first changes all describe the team before the day starts.
  const first = useMemo(() => Math.max(1, data.findIndex((x) => x.path.startsWith("runs/"))), [data]);
  const [at, setAt] = useState(first);
  const [playing, setPlaying] = useState(true);
  const [address, setAddress] = useState("team");
  const speed = 4;
  const done = at >= data.length;
  useEffect(() => {
    if (!playing || done) return;
    const gap = +new Date(data[at].at) - +new Date(data[at - 1].at);
    const t = setTimeout(() => setAt(at + 1), Math.min(LONGEST, Math.max(30, gap / speed)));
    return () => clearTimeout(t);
  }, [playing, at, done, data]);
  const c = useMemo(() => {
    const files: Files = {};
    for (const x of data.slice(0, at)) { if (x.text === null) delete files[x.path]; else files[x.path] = x.text; }
    return readCompany(files);
  }, [data, at]);
  const now = new Date(data[at - 1].at);
  useEffect(() => { document.body.classList.add("replaying"); }, []);
  const [view, ...rest] = address.split("/");
  const office: Office = { c, now, live: false, recording: false, recorded: false, act: async () => undefined, open: setAddress };
  const time = now.toLocaleTimeString("en-GB", { timeZone: c.timezone, hour: "2-digit", minute: "2-digit" });
  return (
    <>
      <Shell office={office} view={view} item={rest.join("/") || undefined} left={<strong className="company">{c.name}</strong>} />
      <div className="player">
        <button className="btn main" onClick={() => { if (done) { setAt(first); setPlaying(true); } else setPlaying(!playing); }}>{done ? "Play again" : playing ? "Pause" : "Play"}</button>
        <input type="range" min={first} max={data.length} value={at} aria-label="Moment of the day" aria-valuetext={time} onChange={(e) => { setAt(+e.target.value); setPlaying(false); }} />
        <time>{time}</time><span className="soft">{practice ? "A practice day. The work is made up." : "A recorded day. Click anything to look closer."}</span>
      </div>
    </>
  );
}
