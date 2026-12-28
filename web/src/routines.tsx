// Everything that starts by itself: when, what comes next, and what was deleted lately.
import { useState } from "react";
import { clock, DAYS, KEEP_ROUTINES, LATE, turns, type Company, type Job, type OldRoutine, type Turn } from "../../shared/model.ts";
import { missing, toolName } from "../../shared/connections.ts";
import { useOffice } from "./api.ts";
import { DAY_NAMES, Dialog, Face, Field, Icon, nameOf } from "./parts.tsx";

const list = (names: string[]) => new Intl.ListFormat("en").format(names);
export const daysText = (days: number[]) => {
  const d = [...days].sort().join();
  return d === "0,1,2,3,4,5,6" ? "Every day" : d === "1,2,3,4,5" ? "Monday to Friday" : d === "0,6" ? "On weekends" : `Every ${list([...days].sort((a, b) => (a || 7) - (b || 7)).map((n) => DAY_NAMES[n]))}`;
};
/** "in 2 h 15 min" */
export function left(ms: number) {
  const m = Math.ceil(ms / 60_000);
  if (m <= 0) return "starting now";
  if (m < 60) return `in ${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `in ${h} h${m % 60 ? ` ${m % 60} min` : ""}` : `in ${Math.floor(h / 24)} ${h < 48 ? "day" : "days"}${h % 24 ? ` ${h % 24} h` : ""}`;
}
const dayNumber = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
/** "today at 22:15". The first day in the list is today. */
const dayText = (days: string[], day: string) => ["today", "tomorrow"][days.indexOf(day)] ?? DAY_NAMES[dayNumber(day)];
const comingDays = (c: Company, now: Date, many: number) => Array.from({ length: many }, (_, n) => new Date(Date.parse(`${clock(c.timezone, now).day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10));
const routinesOf = (c: Company) => c.jobs.filter((j) => j.schedule?.on && !j.ask);
const isComing = (t: Turn, now: Date) => t.state === "next" && +t.at > +now - LATE * 60_000;

/** One employee's routines, in their panel on the Team page. All of it leads to the Routines page. */
export function RoutinesOf({ id }: { id: string }) {
  const { c, open, now } = useOffice();
  const mine = routinesOf(c).filter((j) => j.employee === id);
  const next = turns(c, now, 8).find((t) => t.job.employee === id && isComing(t, now));
  return (
    <>
      <h3>Routines</h3>
      <button className="hers" onClick={() => open("routines")}>
        {next && <span className="next"><small>Next run</small><b>{next.job.title}</b><small>{cap(dayText(comingDays(c, now, 2), next.day))} at {next.job.schedule!.time}, {left(+next.at - +now)}</small></span>}
        {mine.filter((j) => j.id !== next?.job.id).map((j) => <span key={j.id}><b>{j.title}</b><small>{daysText(j.schedule!.days)} at {j.schedule!.time}{missing(c, j).length > 0 && ". Waits for a connection"}</small></span>)}
        {!mine.length && <span><small>Nothing starts by itself yet</small></span>}
        <Icon name="right" size={16} />
      </button>
    </>
  );
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function Routines() {
  const { c, act, live, open, now } = useOffice();
  const [form, setForm] = useState<{ job?: Job }>();
  const [removing, setRemoving] = useState<Job>();
  const [picked, pick] = useState<Turn>();
  const [bin, setBin] = useState(false);
  const all = turns(c, now, 8), days = comingDays(c, now, 7);
  const coming = all.filter((t) => isComing(t, now)), first = coming[0];
  const nextOf = (j: Job) => coming.find((t) => t.job.id === j.id);
  // The closest first. What waits for a connection goes last.
  const rows = routinesOf(c).sort((a, b) => +(nextOf(a)?.at ?? 9e15) - +(nextOf(b)?.at ?? 9e15));
  const old = live ? c.oldRoutines.filter((x) => +now - +new Date(x.at) < KEEP_ROUTINES * 86_400_000) : [];
  const skip = (t: Turn, on: boolean) => act({ type: "skipRoutine", job: t.job.id, slot: t.slot, on });
  const who = (j: Job) => c.employees.find((e) => e.id === j.employee);
  const tools = (j: Job) => list(missing(c, j).map((id) => toolName(c, id)));
  /** With a mouse, the words appear before the click. A finger gets a question first. */
  const press = (t: Turn) => (t.run ? open(`work/${t.run.id}`) : t.state === "missed" || matchMedia("(hover: none)").matches ? pick(t) : skip(t, t.state !== "skipped"));
  const newOne = live && <button className="btn main" onClick={() => setForm({})}>New routine</button>;
  return (
    <div className="page routines">
      <header><h2>Routines</h2>{rows.length > 0 && newOne}</header>

      {!rows.length && <div className="none"><p>Nothing starts by itself yet. Choose a job, the days and a time, and an employee does it without being asked.</p>{newOne}</div>}

      {first && <section className="upnext" aria-label="Next run">
        <Face e={who(first.job)} size={44} />
        <div><b>{first.job.title}</b><p>{nameOf(c, first.job.employee)}, {dayText(days, first.day)} at {first.job.schedule!.time}</p></div>
        <strong>Starts {left(+first.at - +now).replace("starting now", "now")}</strong>
        {live && <button className="btn" onClick={() => skip(first, true)}>Skip this run</button>}
      </section>}

      {rows.length > 0 && <div className="plan" role="table" aria-label="The next seven days">
        <div role="row" className="head"><span role="columnheader">Job</span>{days.map((d, n) => <span role="columnheader" key={d} className={n ? "" : "today"}>{n ? DAYS[dayNumber(d)] : "Today"}<small>{+d.slice(8)}</small></span>)}<span role="columnheader" aria-label="Change or delete" /></div>
        {rows.map((j) => (
          <div role="row" key={j.id}>
            <div role="rowheader"><Face e={who(j)} size={30} /><span><b>{j.title}</b><small>{nameOf(c, j.employee)}{missing(c, j).length > 0 && <>. <button className="link" onClick={() => open(`connections/${missing(c, j)[0]}`)}>Connect {tools(j)}</button> to start it</>}</small></span></div>
            {days.map((d, n) => {
              const t = all.find((x) => x.job.id === j.id && x.day === d), time = j.schedule!.time;
              if (!t) return <span role="cell" key={d} className={n ? "" : "today"} />;
              const state = t.run ? ({ done: "done", failed: "failed", stopped: "stopped", waiting: "asks" } as Record<string, string>)[t.run.status] ?? "working" : t.state;
              const word = { done: "Done", failed: "Failed", stopped: "Cancelled", asks: "Needs you", working: "Working", missed: "Missed", skipped: "Skipped" }[state];
              const does = t.run ? "Open" : state === "missed" ? "Start now" : +t.at <= +now ? "" : state === "skipped" ? "Bring back" : state === "next" ? "Skip" : "";
              const can = does && (live || t.run);
              return (
                <span role="cell" key={d} className={n ? "" : "today"}>
                  <button className={`run ${state} ${nextOf(j) === t ? "soon" : ""}`} disabled={!can} onClick={() => press(t)} aria-label={`${j.title}, ${dayText(days, d)} at ${time}${word ? `. ${word}` : ""}${can ? `. ${does}` : ""}`}>
                    <span><time>{time}</time>{word && <small>{word}</small>}</span>{can && <em>{does}</em>}
                  </button>
                </span>
              );
            })}
            <span role="cell" className="tools">{live && <><button className="icon plain" aria-label={`Change the routine of ${j.title}`} title="Change days or time" onClick={() => setForm({ job: j })}><Icon name="pencil" size={16} /></button><button className="icon plain" aria-label={`Delete the routine of ${j.title}`} title="Delete the routine. The job stays" onClick={() => setRemoving(j)}><Icon name="trash" size={16} /></button></>}</span>
          </div>
        ))}
      </div>}

      {(rows.length > 0 || old.length > 0) && <footer>{rows.length > 0 && <p>Routines start only while this app is open. If the computer was off or asleep for more than {LATE} minutes after the time, the run is marked as missed.</p>}
        {old.length > 0 && <button className="link" onClick={() => setBin(true)}>Recently deleted ({old.length})</button>}</footer>}

      {form && <RoutineForm job={form.job} onClose={() => setForm(undefined)} />}
      {picked && <Dialog title={picked.job.title} onClose={() => pick(undefined)}>
        <p>{picked.state === "missed" ? `This run was missed, because the app wasn’t open at ${picked.job.schedule!.time}.` : `${cap(dayText(days, picked.day))} at ${picked.job.schedule!.time}, by ${nameOf(c, picked.job.employee)}.${picked.state === "skipped" ? " You skipped this run." : ""}`}</p>
        <div className="row"><button className="btn main" onClick={async () => { if (picked.state === "missed") await act({ type: "run", job: picked.job.id }); else await skip(picked, picked.state !== "skipped"); pick(undefined); }}>{picked.state === "missed" ? "Start it now" : picked.state === "skipped" ? "Bring it back" : "Skip this run"}</button><button className="btn" onClick={() => pick(undefined)}>Close</button></div>
      </Dialog>}
      {removing && <Dialog title="Delete this routine?" onClose={() => setRemoving(undefined)}>
        <p><b>{removing.title}</b> won’t start by itself anymore. The job stays with {nameOf(c, removing.employee)}, and you can still start it yourself.</p>
        <p className="soft">You can bring the routine back for {KEEP_ROUTINES} days, under “Recently deleted”.</p>
        <div className="row"><button className="btn main" onClick={async () => { await act({ type: "removeRoutine", job: removing.id }); setRemoving(undefined); }}>Delete the routine</button><button className="btn" onClick={() => setRemoving(undefined)}>Keep it</button></div>
      </Dialog>}
      {bin && old.length > 0 && <Dialog title="Recently deleted" onClose={() => setBin(false)}>
        <p className="soft">Routines stay here for {KEEP_ROUTINES} days. Their jobs were never deleted.</p>
        <ul className="gone">{old.map((x: OldRoutine) => {
          const job = c.jobs.find((j) => j.id === x.job), rest = Math.min(KEEP_ROUTINES, Math.max(1, Math.ceil(KEEP_ROUTINES - (+now - +new Date(x.at)) / 86_400_000)));
          return <li key={x.job + x.at}><span><b>{job?.title ?? x.title}</b><small>{daysText(x.days)} at {x.time}. {job ? `${rest} ${rest === 1 ? "day" : "days"} left` : "Its job was deleted later, so it can’t come back"}</small></span>
            {job && <button className="btn" onClick={() => act({ type: "restoreRoutine", job: x.job, at: x.at })}>Restore</button>}</li>;
        })}</ul>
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
        <fieldset className="routine"><legend>Which days?</legend><div className="row">{[1, 2, 3, 4, 5, 6, 0].map((n) => <button type="button" key={n} className="chip" aria-pressed={days.includes(n)} onClick={() => setDays(days.includes(n) ? days.filter((x) => x !== n) : [...days, n].sort())}>{DAYS[n]}</button>)}</div></fieldset>
        <Field label="At what time?" hint={`In the time of ${c.timezone.replaceAll("_", " ")}.`}><input type="time" required value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        <div className="row"><button className="btn main" disabled={!days.length}>{job ? "Save" : "Create the routine"}</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
      </form>
    </Dialog>
  );
}
