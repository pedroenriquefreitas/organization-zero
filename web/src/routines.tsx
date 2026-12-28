// Everything that starts by itself: when, what comes next, and what was deleted lately.
import { useState } from "react";
import { DAYS, KEEP_ROUTINES, LATE, turns, type Job, type OldRoutine, type Turn } from "../../shared/model.ts";
import { missing, toolName } from "../../shared/connections.ts";
import { useOffice } from "./api.ts";
import { colorOf, DAY_NAMES, Dialog, Face, Field, Icon, nameOf } from "./parts.tsx";

const list = (names: string[]) => new Intl.ListFormat("en").format(names);
export const daysText = (days: number[]) => {
  const d = [...days].sort().join();
  return d === "0,1,2,3,4,5,6" ? "Every day" : d === "1,2,3,4,5" ? "Monday to Friday" : d === "0,6" ? "On weekends" : `Every ${list([...days].sort((a, b) => (a || 7) - (b || 7)).map((n) => DAY_NAMES[n]))}`;
};
/** "in 2 h 15 min" */
function left(ms: number) {
  const m = Math.ceil(ms / 60_000);
  if (m <= 0) return "starting now";
  if (m < 60) return `in ${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `in ${h} h${m % 60 ? ` ${m % 60} min` : ""}` : `in ${Math.floor(h / 24)} ${h < 48 ? "day" : "days"}${h % 24 ? ` ${h % 24} h` : ""}`;
}

export function Routines() {
  const { c, act, live, open, now } = useOffice();
  const [form, setForm] = useState<{ job?: Job }>();
  const [removing, setRemoving] = useState<Job>();
  const week = turns(c, now, 8);
  const today = week.length ? week[0].day : "";
  const days = Array.from({ length: 7 }, (_, n) => new Date(+now + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: c.timezone }));
  const routines = c.jobs.filter((j) => j.schedule?.on && !j.ask);
  const coming = week.filter((t) => t.state === "next" && +t.at > +now - LATE * 60_000);
  // Each routine once, with the closest first.
  const nextOf = (j: Job) => coming.find((t) => t.job.id === j.id);
  const order = [...routines].sort((a, b) => +(nextOf(a)?.at ?? Infinity) - +(nextOf(b)?.at ?? Infinity));
  const old = live ? c.oldRoutines.filter((x) => +now - +new Date(x.at) < KEEP_ROUTINES * 86_400_000) : [];
  const skip = (t: Turn, on: boolean) => act({ type: "skipRoutine", job: t.job.id, slot: t.slot, on });
  const who = (j: Job) => c.employees.find((e) => e.id === j.employee);
  const first = coming[0];
  const dayName = (day: string, n: number) => (n === 0 ? "Today" : n === 1 ? "Tomorrow" : DAY_NAMES[new Date(`${day}T12:00:00Z`).getUTCDay()]);
  return (
    <div className="page routines">
      <div className="title"><div><h2>Routines</h2><p className="soft">Jobs that start by themselves, while the app is open.</p></div>{live && <button className="btn main" onClick={() => setForm({})}>New routine</button>}</div>

      {first && <section className="upnext" aria-label="Next to start" style={{ "--c": colorOf(who(first.job)) } as React.CSSProperties}>
        <Face e={who(first.job)} size={54} />
        <div><small>Next up</small><b>{first.job.title}</b><small>{nameOf(c, first.job.employee)}, {days.indexOf(first.day) >= 0 ? dayName(first.day, days.indexOf(first.day)).toLowerCase() : first.day} at {first.job.schedule!.time}</small></div>
        <strong>{left(+first.at - +now)}</strong>
        {live && <button className="btn" onClick={() => skip(first, true)}>Skip this one</button>}
      </section>}

      {routines.length > 0 ? <>
        <div className="week" role="list" aria-label="The next seven days">{days.map((day, n) => {
          const here = week.filter((t) => t.day === day);
          return (
            <section key={day} role="listitem" className={n === 0 ? "today" : ""} aria-label={dayName(day, n)}>
              <h3>{n < 2 ? dayName(day, n) : dayName(day, n).slice(0, 3)} <span>{+day.slice(8)}</span></h3>
              {here.map((t) => {
                const text = { ran: t.run?.status === "done" ? "Done" : t.run?.status === "failed" ? "Couldn’t finish" : t.run?.status === "stopped" ? "Cancelled" : t.run?.status === "waiting" ? "Needs you" : "Working", skipped: "Skipped", missed: "Missed", waits: `Needs ${list(missing(c, t.job).map((id) => toolName(c, id)))}`, next: "" }[t.state];
                return (
                  <div key={t.slot + t.job.id} className={`turn ${t.state}`} style={{ "--c": colorOf(who(t.job)) } as React.CSSProperties}>
                    <button className="what" title={t.job.title} onClick={() => (t.run ? open(`work/${t.run.id}`) : live && setForm({ job: t.job }))}><time>{t.job.schedule!.time}</time><b>{t.job.title}</b><small>{nameOf(c, t.job.employee)}</small></button>
                    {text && <em>{text}</em>}
                    {live && t.state === "next" && <button className="link" aria-label={`Skip ${t.job.title} on ${dayName(day, n)}`} onClick={() => skip(t, true)}>Skip</button>}
                    {live && t.state === "skipped" && +t.at > +now && <button className="link" onClick={() => skip(t, false)}>Bring back</button>}
                    {live && t.state === "missed" && <button className="link" onClick={() => act({ type: "run", job: t.job.id })}>Start it now</button>}
                  </div>
                );
              })}
              {!here.length && <p className="soft">Free</p>}
            </section>
          );
        })}</div>

        <section><h3>All routines</h3><ul className="tools-on">{order.map((j) => {
          const t = nextOf(j), waits = missing(c, j);
          return (
            <li key={j.id}><Face e={who(j)} size={36} /><span className="grow"><b>{j.title}</b><small>{nameOf(c, j.employee)}. {daysText(j.schedule!.days)} at {j.schedule!.time}. {waits.length ? <em className="lacks">Waits until you connect {list(waits.map((id) => toolName(c, id)))}</em> : t ? `Next ${left(+t.at - +now)}` : ""}</small></span>
              {live && <span className="row"><button className="btn" onClick={() => setForm({ job: j })}>Change</button><button className="icon plain" aria-label={`Delete the routine of ${j.title}`} title="Delete the routine" onClick={() => setRemoving(j)}><Icon name="trash" /></button></span>}</li>
          );
        })}</ul></section>
        <p className="where"><b>The app must be open.</b> If it’s closed, or this computer sleeps at that time, a routine still starts when you’re back within {LATE} minutes. After that it counts as missed, and you can start it here with one click.</p>
      </> : <div className="empty"><h2>No routines yet</h2><p>Choose a job, the days and a time, and it starts by itself.</p>{live && <button className="btn main" onClick={() => setForm({})}>New routine</button>}</div>}

      {old.length > 0 && <details className="bin"><summary><Icon name="trash" size={16} /> Deleted routines ({old.length})</summary><ul className="tools-on">{old.map((x: OldRoutine) => {
        const job = c.jobs.find((j) => j.id === x.job), rest = Math.max(1, Math.ceil(KEEP_ROUTINES - (+now - +new Date(x.at)) / 86_400_000));
        return <li key={x.job + x.at}><span className="grow"><b>{job?.title ?? x.title}</b><small>{daysText(x.days)} at {x.time}. {job ? `Kept for ${rest} more ${rest === 1 ? "day" : "days"}` : "Its job was deleted, so it can’t come back"}</small></span>
          {job && <button className="btn" onClick={() => act({ type: "restoreRoutine", job: x.job, at: x.at })}>Restore</button>}</li>;
      })}</ul></details>}

      {form && <RoutineForm job={form.job} onClose={() => setForm(undefined)} />}
      {removing && <Dialog title="Delete this routine?" onClose={() => setRemoving(undefined)}>
        <p><b>{removing.title}</b> won’t start by itself anymore. The job stays with {nameOf(c, removing.employee)}, and you can still start it yourself.</p>
        <p className="soft">You can bring the routine back for {KEEP_ROUTINES} days, under “Deleted routines”.</p>
        <div className="row"><button className="btn main" onClick={async () => { await act({ type: "removeRoutine", job: removing.id }); setRemoving(undefined); }}>Delete the routine</button><button className="btn" onClick={() => setRemoving(undefined)}>Keep it</button></div>
      </Dialog>}
    </div>
  );
}

function RoutineForm({ job, onClose }: { job?: Job; onClose: () => void }) {
  const { c, act } = useOffice();
  const free = c.jobs.filter((j) => !j.ask && !j.schedule?.on);
  const [id, setId] = useState(job?.id ?? free[0]?.id ?? "");
  const [days, setDays] = useState(job?.schedule?.days ?? [1, 2, 3, 4, 5]);
  const [time, setTime] = useState(job?.schedule?.time ?? "09:00");
  if (!job && !free.length) return <Dialog title="New routine" onClose={onClose}><p>Every job that can start by itself already has a routine. Add another job to an employee first, on the Team page.</p><div className="row"><button className="btn main" onClick={onClose}>OK</button></div></Dialog>;
  return (
    <Dialog title={job ? job.title : "New routine"} onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "saveRoutine", job: id, days, time })) onClose(); }}>
        {!job && <Field label="Which job?" hint="Jobs that need something from you each time aren’t on this list."><select value={id} onChange={(e) => setId(e.target.value)}>{free.map((j) => <option key={j.id} value={j.id}>{nameOf(c, j.employee)}: {j.title}</option>)}</select></Field>}
        <fieldset className="routine"><legend>Which days?</legend><div className="row">{DAYS.map((d, n) => <button type="button" key={d} className="chip" aria-pressed={days.includes(n)} onClick={() => setDays(days.includes(n) ? days.filter((x) => x !== n) : [...days, n].sort())}>{d}</button>)}</div></fieldset>
        <Field label="At what time?" hint={`In the time of ${c.timezone.replaceAll("_", " ")}.`}><input type="time" required value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        <div className="row"><button className="btn main" disabled={!days.length}>{job ? "Save" : "Create the routine"}</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
      </form>
    </Dialog>
  );
}
