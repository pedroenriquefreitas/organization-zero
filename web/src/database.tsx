// Connecting a database, and choosing what employees can see in it.
import { language, tr } from "../../shared/language.ts";
import { useState } from "react";
import { leaders, type Collection, type Database, type Job } from "../../shared/model.ts";
import { call, useOffice } from "./api.ts";
import { JobForm, newJob } from "./editors.tsx";
import { Icon } from "./parts.tsx";

const IDEA = tr`Look at how engaged our users were in the last 14 days, compared with the 14 days before.

Tell me how many were active each day, how many came back, and what they did most. End with the one change that matters most and what you would look at next. Keep it under 250 words, with one small table.`;

export function DatabaseSettings({ id }: { id: string }) {
  const { c, act, open } = useOffice();
  const [address, setAddress] = useState("");
  const [names, setNames] = useState<string[]>();
  const [map, setMap] = useState<Database>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sure, setSure] = useState(false);
  const [job, setJob] = useState<Job>();
  const send = async (data: object) => {
    setBusy(true);
    setError("");
    try { return await call(`companies/${id}/database`, data); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const look = async (db?: string) => {
    const r = await send({ type: "look", address, db: db ?? (address ? undefined : c.database?.name) });
    if (r?.choose) setNames(r.choose);
    if (r?.map) { setMap(r.map); setNames(undefined); setAddress(""); }
  };
  const readers = c.employees.filter((e) => !leaders(c).includes(e.id));
  const count = c.database?.collections.filter((x) => x.open).length ?? 0;
  return (
    <section className="database" aria-label={tr`Database`}>
      {map ? <Map value={map} busy={busy} onCancel={() => setMap(undefined)} onSave={async (database) => { if (await send({ type: "save", database })) setMap(undefined); }} />
        : names ? <>
          <p>{tr`This address has more than one database. Which one do you want to use?`}</p>
          <div className="row">{names.map((n) => <button key={n} className="chip" disabled={busy} onClick={() => look(n)}>{n}</button>)}</div>
        </>
          : c.database ? <>
            <p>{tr`Your employees can read ${count} ${count === 1 ? tr`collection` : tr`collections`} of “${c.database.name}”. They can’t change anything in it.`}</p>
            <div className="row">
              <button className="btn main" onClick={() => setJob({ ...newJob((readers[0] ?? c.employees[0]).id), autonomy: "auto", data: true, instructions: IDEA })}>{tr`Create a job that reads it`}</button>
              <button className="btn" disabled={busy} onClick={() => look()}>{busy ? tr`Looking inside` : tr`Choose what they see`}</button>
              <button className="btn quiet" disabled={busy} onClick={async () => { if (!sure) return setSure(true); await send({ type: "disconnect" }); setSure(false); }}>{sure ? tr`Yes, disconnect it` : tr`Disconnect`}</button>
            </div>
          </> : <>
            <p className="soft">{tr`Connect a MongoDB database, and your employees can answer questions with your own numbers, such as how many people came back this week. They can only read.`}</p>
            <form className="row keyform" onSubmit={(e) => { e.preventDefault(); look(); }}>
              <input type="password" autoComplete="off" required aria-label={tr`Address of the database`} placeholder="mongodb+srv://…" value={address} onChange={(e) => setAddress(e.target.value)} />
              <button className="btn" disabled={busy}>{busy ? tr`Looking inside` : tr`Connect`}</button>
            </form>
            <details><summary>{tr`How to get this address from MongoDB Atlas`}</summary><ol className="howto">
              <li>{tr`In Atlas, open`} <b>{tr`Database Access`}</b> {tr`and choose`} <b>{tr`Add New Database User`}</b>.</li>
              <li>{tr`Pick a new user name and password. As its role, choose`} <b>{tr`Only read any database`}</b>{tr`. Don’t use the user your product uses.`}</li>
              <li>{tr`Open`} <b>{tr`Network Access`}</b> {tr`and add the IP address of this computer.`}</li>
              <li>{tr`In your cluster, choose`} <b>{tr`Connect`}</b>{tr`, then`} <b>{tr`Drivers`}</b>{tr`, and copy the address. Put the new user’s name and password in it, and paste it here.`}</li>
            </ol></details>
            <p className="soft">{tr`The address stays in a file on this computer. If its user could change your data, the app refuses it.`}</p>
          </>}
      {error && <p className="banner" role="alert">{error}</p>}
      {job && <JobForm value={job} employees={c.employees} tools={{ database: c.database, connections: c.connections }} onClose={() => setJob(undefined)} onSave={async (j) => { if (await act({ type: "saveJob", job: j })) { setJob(undefined); open("team"); } }} />}
    </section>
  );
}

function Map({ value, busy, onSave, onCancel }: { value: Database; busy: boolean; onSave: (d: Database) => void; onCancel: () => void }) {
  const [d, set] = useState(value);
  const change = (name: string, x: Partial<Collection>) => set({ ...d, collections: d.collections.map((c) => (c.name === name ? { ...c, ...x } : c)) });
  const open = d.collections.filter((c) => c.open).length;
  return (
    <div className="map">
      <p><b>{tr`Choose what your employees can see in “${d.name}”.`}</b> {tr`What they read is sent to Claude or ChatGPT, whichever you use, so fields that look personal, such as names and emails, start hidden. Please check them, because the app can only guess.`}</p>
      <ul>{d.collections.map((c) => {
        const seen = c.fields.filter((f) => f.open).length;
        return (
          <li key={c.name} className={c.open ? "on" : ""}>
            <label><input type="checkbox" checked={c.open} onChange={(e) => change(c.name, { open: e.target.checked })} /><span><b>{c.name}</b><small>{tr`${c.count.toLocaleString(language())} documents. ${c.open ? tr`${seen} of ${c.fields.length} fields visible` : tr`Hidden`}`}</small></span></label>
            {c.open && <details><summary>{tr`Fields`}</summary><div className="row">{c.fields.map((f) => (
              <button type="button" key={f.path} className="chip" aria-pressed={f.open} title={f.personal ? tr`Looks personal` : f.type} onClick={() => change(c.name, { fields: c.fields.map((x) => (x.path === f.path ? { ...x, open: !x.open } : x)) })}>
                {f.open && <Icon name="check" size={14} />}{f.path}{f.personal && <small>{tr`looks personal`}</small>}</button>
            ))}</div></details>}
          </li>
        );
      })}</ul>
      <div className="row"><button className="btn main" disabled={busy || !open} onClick={() => onSave(d)}>{tr`Let them read ${open === 1 ? tr`this collection` : tr`these ${open} collections`}`}</button><button className="btn quiet" onClick={onCancel}>{tr`Cancel`}</button></div>
    </div>
  );
}
