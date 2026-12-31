// The screens of a company.
import { listed, tr } from "../../shared/language.ts";
import { useEffect, useMemo, useRef, useState } from "react";
import { askerOf, atWork, below, costOf, FORUM_READ, handOver, inbox, leaders, links, moveUnder, overLimit, planOf, reports, ruleFrom, rulesFor, toRead, type Employee, type Job, type Rule, type Run, type Structure, usualCost, wayDown } from "../../shared/model.ts";
import { Pictures } from "./pictures.tsx";
import { useAbout, call, useOffice, type Home } from "./api.ts";
import { Kind, OrgChart, STRUCTURES } from "./chart.tsx";
import { missing, toolName } from "../../shared/connections.ts";
import { needsText, readsText, waitingFor as waitingTools } from "./connections.tsx";
import { AboutButton, EmployeeForm, JobForm, newEmployee, newJob, RuleEditor } from "./editors.tsx";
import { NewManager, NobodyToManage, type Takes } from "./managers.tsx";
import { activityText } from "../../shared/log.ts";
import { LanguageSelect, TeamLanguage } from "./languages.tsx";
import { AiChoice, ConnectAi } from "./ai.tsx";
import { Choice, colorOf, Dialog, Face, Field, Icon, LEVELS, nameOf, price, team, Text, usd, when, Who } from "./parts.tsx";
import { RoutinesOf } from "./routines.tsx";
import { YourEmail } from "./email.tsx";
import { Write } from "./voice.tsx";
import { BuildTeam } from "./wants.tsx";
import { linesOf, teamBehind } from "../../shared/plan.ts";
import { Plans } from "./plan.tsx";
import { startedBy, statusOf, waitingFor } from "./run.tsx";

/** Starts a job, and first asks for what it needs. */
export function StartButton({ job, small }: { job: Job; small?: boolean }) {
  const { c, act, open } = useOffice();
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  useEffect(() => { if (sent) { const t = setTimeout(() => setSent(false), 2500); return () => clearTimeout(t); } }, [sent]);
  // A leader starts with a plan, and nobody works before the person said yes to it.
  if (leaders(c).includes(job.employee) && planOf(c, job.employee)?.id === job.id) {
    if (c.plans.some((p) => p.status === "working" || p.status === "ready")) return <button className="btn main" onClick={() => open("board")}>{tr`See the plan`}</button>;
    // One click is enough. Who wants something special writes it on the board.
    return <button className="btn main" disabled={sent} onClick={async () => { setSent(true); if (await act({ type: "plan", by: job.employee })) open("board"); }}>{tr`Make a plan`}</button>;
  }
  const [waits] = missing(c, job);
  if (waits) return <button className="btn" onClick={() => open(`connections/${waits}`)}>{tr`Connect`}</button>;
  const go = async (request = "") => { const r = await act({ type: "run", job: job.id, request }); if (r) { setAsking(false); setText(""); setSent(true); } };
  return (
    <>
      <button className={`btn ${small ? "" : "main"}`} disabled={sent} onClick={() => (job.ask ? setAsking(true) : go())}>{sent ? tr`Sent` : tr`Start`}</button>
      {asking && <Dialog title={job.title} onClose={() => setAsking(false)}>
        <form onSubmit={(e) => { e.preventDefault(); go(text); }}>
          <Field label={job.ask!}><Write autoFocus required rows={5} value={text} onText={(text) => setText(text)} /></Field>
          <div className="row"><button className="btn main">{tr`Start`}</button><button type="button" className="btn" onClick={() => { setAsking(false); open("board"); }}>{tr`Go to the board`}</button></div>
        </form>
      </Dialog>}
    </>
  );
}

/** A manager has no jobs. The person asks them for anything, and they plan and give out the work. */
function Manages({ e, onPlan }: { e: Employee; onPlan: (job: Job) => void }) {
  const { c, act, open } = useOffice();
  const [text, setText] = useState("");
  const plan = planOf(c, e.id);
  const alone = !below(c, e.id).length, deciding = c.plans.some((p) => p.status === "working" || p.status === "ready");
  const people = reports(c, e.id).map((id) => nameOf(c, id));
  if (!plan) return null;
  return (
    <>
      <h3>{tr`Manages`}</h3>
      <p>{people.length ? listed(people) : tr`Nobody yet`}</p>
      <p className="soft">{tr`Managers don’t have jobs. ${e.name} plans, gives work to the team and checks it.`}</p>
      <form className="composer askbox" onSubmit={async (x) => { x.preventDefault(); if (await act(alone ? { type: "run", job: plan.id, request: text.trim() } : { type: "plan", by: e.id, goal: text.trim() })) { setText(""); open("board"); } }}>
        <Write required={alone} rows={3} value={text} aria-label={tr`Ask ${e.name} for something`} placeholder={alone ? tr`Ask ${e.name} for something.` : tr`What do you need? Or leave it empty, and ${e.name} decides what matters most.`} onText={setText} />
        <div className="tools"><button className="btn main" disabled={deciding && !alone}>{tr`Ask ${e.name}`}</button><small>{deciding && !alone ? tr`First decide about the plan on the board.` : alone ? "" : tr`You get a plan first. Nobody starts before your yes.`}</small></div>
      </form>
      <button className="link" onClick={() => onPlan(plan)}>{tr`Change how ${e.name} plans`}</button>
    </>
  );
}

export function Team({ arrived = [] }: { /** Work that landed in the inbox a moment ago. */ arrived?: Run[] }) {
  const { c, act, open, now, connected = false } = useOffice();
  const about = useAbout();
  const [chosen, choose] = useState(links(c)[0]?.[1]);
  const [edit, setEdit] = useState<{ employee?: Employee; job?: Job; structure?: boolean; build?: boolean }>({});
  const working = [...c.runs.filter((r) => r.status === "working").map(atWork), ...c.plans.filter((p) => p.status === "working" || p.lines.some((l) => l.gaps?.open)).map((p) => p.by)];
  // Everyone who had a part in something finished keeps a tick until the person reads it.
  const ready = useMemo(() => [...new Set(toRead(c).flatMap((r) => (r.status === "done" ? teamBehind(c, r).map((h) => h.id) : [r.employee])))], [c]);
  const telling = c.plans.find((p) => p.status === "working" && p.yes);
  const recent = (iso?: string) => !!iso && +now - +new Date(iso) < 12000 && +now >= +new Date(iso);
  const moving = [
    ...c.runs.filter((r) => r.kind === "job" && r.trigger.by !== "schedule" && (r.status === "working" || recent(r.createdAt))).flatMap((r): [string, string][] => (r.checking ? [[r.employee, r.checking]] : r.redo && r.review?.asked && r.status === "working" ? [[r.review.by, r.employee]]
      // Work from the plan comes from whoever wrote it, down the lines of the chart.
      : r.trigger.plan ? wayDown(c, askerOf(c, r), r.employee) : [[r.trigger.employee ?? "you", r.employee]])),
    ...c.runs.filter((r) => recent(r.waiting?.at)).map((r): [string, string] => [r.employee, "you"]),
    // Right after the yes, whoever leads tells everyone what the person answered.
    ...(telling ? linesOf(telling).flatMap((l) => wayDown(c, telling.by, l.employee)) : []),
  ].filter(([a, b], i, all) => all.findIndex(([x, y]) => x === a && y === b) === i);
  const e = c.employees.find((x) => x.id === chosen) ?? c.employees[0];
  const lead = leaders(c);
  const leading = !!e && lead.includes(e.id);
  const jobs = c.jobs.filter((j) => j.employee === e?.id && !(leading && j.id === planOf(c, e.id)?.id));
  const [put, setPut] = useState<{ id: string; boss: string }>();
  const move = (id: string, boss: string) => { if (boss === "you" || lead.includes(boss)) act({ type: "move", id, boss }); else setPut({ id, boss }); };
  const [all, setAll] = useState(false);
  useEffect(() => setAll(false), [chosen]);
  const past = c.runs.filter((r) => r.employee === e?.id && r.kind === "job");
  const waiting = inbox(c).length;
  const stuck = waitingTools(c);
  const waitingJobs = c.jobs.filter((j) => missing(c, j).length).length;
  const entry = links(c).filter(([a]) => a === "you").map(([, b]) => b);
  const starter = entry.find((id) => leaders(c).includes(id));
  const first = (starter && planOf(c, starter)) ?? c.jobs.find((j) => entry.includes(j.employee)) ?? c.jobs[0];
  return (
    <div className="teamview">
      <section className="stage" aria-label={tr`Org chart`}>
        <div className="stagebar">
          <button className="icon plain" title={tr`How the team works together: ${STRUCTURES.find(([s]) => s === c.structure)?.[1]}`} aria-label={tr`Change how the team works together`} onClick={() => setEdit({ structure: true })}><Icon name="chart" /></button>
          <button className="btn small" onClick={() => setEdit({ build: true })}><Icon name="person" /> {tr`Grow the team`}</button>
        </div>
        <OrgChart team={c} chosen={e?.id} onChoose={choose} onMove={move} onYou={() => open("inbox")} needsYou={waiting} news={toRead(c).length} working={working} moving={moving} ready={ready} arriving={arrived.map((r) => [r.id, r.review?.by ?? r.employee])} />
        {c.employees.length > 1 && <p className="soft tip">{tr`Drag someone onto a colleague to change who they report to.`}</p>}
        {stuck.length > 0 && <div className="first"><span><b>{tr`${waitingJobs === 1 ? tr`One job waits` : tr`${waitingJobs} jobs wait`} for a connection.`}</b> {listed(stuck.map((w) => toolName(c, w.id)))}.</span><button className="btn main" onClick={() => open("connections")}>{tr`Connect`}</button></div>}
        {telling && <div className="first" role="status"><span><b>{tr`${nameOf(c, telling.by)} is telling everyone what you said`}</b></span></div>}
        {!c.runs.length && first && !stuck.length && !c.plans.some((p) => p.status === "working") && <div className="first"><span><b>{tr`Your team is ready.`}</b> {leaders(c).includes(first.employee) ? tr`${nameOf(c, first.employee)} can plan the first week with you.` : tr`Start with ${nameOf(c, first.employee)}: ${first.title.toLowerCase()}.`}</span><StartButton job={first} /></div>}
      </section>
      {e && <aside aria-label={e.name}>
        <div className="person"><Face e={e} size={60} working={working.includes(e.id)} /><div><h2><Kind key={e.id} team={c} id={e.id} size={20} />{e.name}</h2><p className="soft">{e.role}{e.leads && !e.role.toLowerCase().includes(tr`manager`) ? tr`, manager` : ""}</p></div>
          <button className="link" onClick={() => setEdit({ employee: e })}>{tr`Edit`}</button></div>
        <p className="bio">{e.instructions}</p>
        <p className="soft note">{tr`Knows everything in`} <AboutButton about={about} more={<Pictures />}>{tr`About ${c.name}`}</AboutButton>{e.offline && tr`. Can’t use the internet`}</p>
        {leading && <Manages key={e.id} e={e} onPlan={(job) => setEdit({ job })} />}
        {(!leading || jobs.length > 0) && <h3>{leading ? tr`Jobs to give away` : tr`Jobs`}</h3>}
        {leading && jobs.length > 0 && <p className="soft">{tr`These are from before. Choose “Edit” and give each one to an employee. Until then they still work.`}</p>}
        {jobs.map((j) => (
          <div className="job" key={j.id}>
            <div><b>{j.title}</b><small>{needsText(c, j) ? <em className="lacks">{needsText(c, j)}</em> : <>{LEVELS[j.autonomy][0]}{readsText(c, j) && `. ${readsText(c, j)}`}</>}{!!usualCost(c, j) && tr`. Usually ${usd(usualCost(c, j)!)}`}</small></div>
            <div className="row"><button className="link" onClick={() => setEdit({ job: j })}>{tr`Edit`}</button><StartButton job={j} /></div>
          </div>
        ))}
        {!leading && <button className="btn" onClick={() => setEdit({ job: newJob(e.id) })}>{tr`Add a job`}</button>}
        <RoutinesOf id={e.id} />
        <h3>{tr`Latest work`}</h3>
        {past.length ? <div className="past">{past.slice(0, all ? 100 : 5).map((r) => (
          <button key={r.id} onClick={() => open(`work/${r.id}`)}><span><b>{r.title}</b><small>{when(c, r.createdAt)}. {startedBy(c, r)}</small></span><em className={r.status}>{statusOf(r)}</em></button>
        ))}</div> : <p className="soft">{tr`Nothing yet. What ${e.name} does appears here, with every step and rule behind it.`}</p>}
        {past.length > 5 && !all && <button className="link" onClick={() => setAll(true)}>{tr`Show all ${past.length}`}</button>}
        <h3>{tr`Rules ${e.name} follows`}</h3>
        <div className="row">{rulesFor(c, e.id).map((r) => <button key={r.number} className="num" title={r.text} onClick={() => open(`rules/${r.number}`)}>{tr`Rule ${r.number}`}</button>)}</div>
      </aside>}
      {edit.employee && <EmployeeForm value={edit.employee} about={about} chart={c} onClose={() => setEdit({})}
        onSave={async (employee, team, takes) => { const r = await act({ type: "saveEmployee", employee, team, takes }); if (r) { setEdit({}); choose(r.result); } }}
        onRemove={edit.employee.id ? async () => { if (await act({ type: "removeEmployee", id: edit.employee!.id })) setEdit({}); } : undefined} />}
      {edit.job && <JobForm value={edit.job} plans={leaders(c).includes(edit.job.employee) && planOf(c, edit.job.employee)?.id === edit.job.id ? nameOf(c, edit.job.employee) : undefined}
        employees={c.employees.filter((x) => !lead.includes(x.id) || x.id === edit.job!.employee)} tools={{ database: c.database, connections: c.connections }} onClose={() => setEdit({})}
        onSave={async (job) => { if (await act({ type: "saveJob", job })) setEdit({}); }}
        onRemove={edit.job.id && planOf(c, edit.job.employee)?.id !== edit.job.id || edit.job.id && !lead.includes(edit.job.employee) ? async () => { if (await act({ type: "removeJob", id: edit.job!.id })) setEdit({}); } : undefined} />}
      {put && <NewManager before={c} after={moveUnder(c, put.id, put.boss)} who={[put.boss]} onClose={() => setPut(undefined)}
        onConfirm={async (takes) => { const r = await act({ type: "move", ...put, takes }); if (r) { setPut(undefined); choose(put.boss); } }} />}
      <NobodyToManage team={c} onEmployee={(id) => act({ type: "saveEmployee", employee: { ...c.employees.find((x) => x.id === id)!, leads: false } })} />
      {edit.build && <BuildTeam connected={connected} onClose={() => setEdit({})} onManual={() => setEdit({ employee: newEmployee(c.employees.length) })} />}
      {edit.structure && <StructureDialog onClose={() => setEdit({})} />}
    </div>
  );
}

function StructureDialog({ onClose }: { onClose: () => void }) {
  const { c, act } = useOffice();
  const [t, set] = useState<Shape>({ structure: c.structure, coordinator: c.coordinator ?? c.employees[0]?.id, director: c.director });
  const [asking, setAsking] = useState(false);
  const after = { ...c, ...t };
  const who = handOver(c, after).map((x) => x.id);
  const save = async (takes?: Takes) => { if (await act({ type: "saveCompany", changes: t, takes })) onClose(); };
  return (
    <Dialog title={tr`How your team works together`} onClose={onClose} wide>
      {asking && <NewManager before={c} after={after} who={who} onClose={() => setAsking(false)} onConfirm={save} />}
      <StructurePicker employees={c.employees} value={t} onChange={set} />
      <p className="soft">{tr`The app follows this chart. Employees can only give work to the people they’re connected to. To add a manager, drag someone onto a colleague in the org chart.`}</p>
      <div className="row"><button className="btn main" onClick={() => (who.length ? setAsking(true) : save())}>{tr`Use this structure`}</button></div>
    </Dialog>
  );
}
type Shape = { structure: Structure; coordinator?: string; director?: string };
export function StructurePicker({ employees, value, onChange, onMove }: { employees: Employee[]; value: Shape; onChange: (t: Shape) => void; onMove?: (id: string, boss: string) => void }) {
  const pick = (structure: Shape["structure"]) => {
    const coordinator = value.coordinator ?? employees[0]?.id;
    const director = value.director && value.director !== coordinator ? value.director : employees.find((e) => e.id !== coordinator)?.id;
    onChange({ structure, coordinator, director });
  };
  const possible = STRUCTURES.filter(([s]) => (s === "director" ? employees.length > 2 : s === "coordinator" || s === "open" ? employees.length > 1 : true));
  const select = (label: string, key: "coordinator" | "director") => (
    <Field label={label}><select value={value[key] ?? ""} onChange={(e) => onChange({ ...value, [key]: e.target.value })}>{employees.map((e) => <option key={e.id} value={e.id}>{e.name}, {e.role}</option>)}</select></Field>
  );
  return (
    <div className="structure">
      <div>
        <Choice label={tr`Structure`} value={value.structure} options={possible} onChange={pick} />
        {value.structure === "director" && select(tr`Director`, "director")}
        {(value.structure === "coordinator" || value.structure === "director") && select(tr`Coordinator`, "coordinator")}
      </div>
      <OrgChart team={{ ...value, employees }} onMove={onMove} small />
    </div>
  );
}

export function Board({ item }: { item?: string }) {
  const { c, open, now } = useOffice();
  const columns: [string, string, Run["status"][]][] = [
    [tr`Up next`, tr`Nothing in line`, ["next"]], [tr`Working`, tr`Everyone is free`, ["working"]],
    [tr`Needs you`, c.plans.some((p) => p.status === "ready") ? tr`The plan above needs you` : tr`Nothing needs you`, ["waiting"]], [tr`Done`, tr`No finished work yet`, ["done", "failed", "stopped"]]];
  return (
    <><Plans by={item?.startsWith("plan-") ? item.slice(5) : undefined} />
    {!leaders(c).length && !c.runs.length && <div className="planspace"><p className="soft">{tr`Nothing has started yet. You start a job on the person who does it.`}</p><div className="row"><button className="btn main" onClick={() => open("team")}>{tr`Go to the team`}</button></div></div>}
    <div className="board">
      {columns.map(([name, none, statuses]) => {
        const runs = c.runs.filter((r) => statuses.includes(r.status)).slice(0, statuses.includes("done") ? 25 : 100);
        return (
          <section key={name} className={`col ${statuses.includes("waiting") ? "me" : ""}`} aria-label={name}>
            <h2><span>{name}</span><span>{runs.length}</span></h2>
            {runs.map((r) => {
              const e = c.employees.find((x) => x.id === r.employee);
              return (
                <button key={r.id} className={`card ${r.status}`} style={{ "--c": colorOf(e) } as React.CSSProperties} onClick={() => open(r.status === "waiting" ? `inbox/${r.id}` : `work/${r.id}`)}>
                  <Face e={r.checking ? c.employees.find((x) => x.id === r.checking) : e} size={34} working={r.status === "working"} />
                  <span><b>{r.title}</b><small>{nameOf(c, r.employee)}. {startedBy(c, r)}</small></span>
                  {r.activity.some((a) => a.kind === "step") && <span className="bars" aria-hidden="true">{r.activity.filter((a) => a.kind === "step").map((_, i) => <i key={i} />)}</span>}
                  <small className="state">{
                    r.status === "working" ? (r.activity.length ? activityText(r.activity.at(-1)!) : tr`Getting started`)
                      : r.status === "waiting" ? waitingFor(c, r)
                        : r.status === "next" ? (overLimit(c, r, now) ? tr`Today’s money is used up` : tr`Waiting for ${nameOf(c, r.employee)}`)
                          : r.status === "failed" ? tr`Couldn’t finish` : r.status === "stopped" ? tr`Stopped by you, ${price(r)}` : `${when(c, r.finishedAt!)}, ${price(r)}`}</small>
                </button>
              );
            })}
            {!runs.length && <p className="soft none">{none}</p>}
          </section>
        );
      })}
    </div></>
  );
}

export function Rules({ number }: { number?: number }) {
  const { c, act, open } = useOffice();
  const [editing, setEditing] = useState<number>(); // 0 is a new rule.
  const [removed, setRemoved] = useState<number[]>([]); // Just deleted, so they can still be brought back in place.
  const [old, setOld] = useState(false);
  const active = c.rules.filter((r) => r.status === "active");
  const gone = c.rules.filter((r) => (r.status === "retired" || r.status === "declined") && !removed.includes(r.number));
  const uses = (n: number) => c.runs.filter((r) => r.decisions.some((d) => d.rules.includes(n)));
  useEffect(() => { if (number) document.getElementById(`rule-${number}`)?.scrollIntoView({ block: "center" }); }, [number]);
  const set = (r: Rule, status: string) => act({ type: "saveRule", number: r.number, text: r.text, appliesTo: r.appliesTo, status });
  const listed = c.rules.filter((r) => r.status === "active" || removed.includes(r.number));
  const show = old || gone.some((r) => r.number === number) ? [...listed, ...gone] : listed;
  return (
    <div className="page">
      <div className="title"><div><h2>{tr`Rulebook`}</h2><p className="soft">{tr`Employees read their rules before every job. When a rule decides something, you see its number.`}</p></div>
        <button className="btn main" onClick={() => setEditing(0)}>{tr`Write a rule`}</button></div>
      <ol className="rules">
        {editing === 0 && <li className="editing"><b><Icon name="plus" size={28} /></b><RuleEditor employees={c.employees} onClose={() => setEditing(undefined)} onSave={async (v) => { if (await act({ type: "saveRule", ...v })) setEditing(undefined); }} /></li>}
        {show.map((r) => {
          const used = uses(r.number);
          if (r.status !== "active" && removed.includes(r.number)) return (
            <li key={r.number} className="removed" role="status"><b>{r.number}</b><p>{tr`Rule ${r.number} was deleted. Nobody follows it anymore.`}</p>
              <button className="btn" onClick={async () => { if (await set(r, "active")) setRemoved(removed.filter((n) => n !== r.number)); }}>{tr`Undo`}</button></li>
          );
          if (editing === r.number) return (
            <li key={r.number} id={`rule-${r.number}`} className="editing"><b>{r.number}</b>
              <RuleEditor rule={r} employees={c.employees} onClose={() => setEditing(undefined)} onSave={async (v) => { if (await act({ type: "saveRule", number: r.number, status: "active", ...v })) setEditing(undefined); }} /></li>
          );
          const text = <><span className="ruletext">{r.text}</span><small>{team(c, r.appliesTo)}. {r.by === "you" ? tr`Written by you` : tr`Proposed by ${nameOf(c, r.by)}`}{r.status === "retired" ? tr`. Deleted` : r.status === "declined" ? tr`. You declined it` : ""}</small></>;
          return (
            <li key={r.number} id={`rule-${r.number}`} className={`${r.number === number ? "on" : ""} ${r.status !== "active" ? "off" : "editable"}`}>
              <b>{r.number}</b>
              <div>
                {r.status === "active" ? <button className="open" onClick={() => setEditing(r.number)} aria-label={tr`Edit rule ${r.number}: ${r.text}`}>{text}</button> : <div className="open">{text}</div>}
                {used.length > 0 && <details><summary>{tr`Decided something in ${used.length} ${used.length === 1 ? tr`job` : tr`jobs`}`}</summary>{used.slice(0, 8).map((u) => <button key={u.id} className="link" onClick={() => open(`work/${u.id}`)}>{u.title}, {when(c, u.createdAt)}</button>)}</details>}
                {r.history.length > 0 && <details><summary>{tr`Earlier versions`}</summary>{r.history.map((h, i) => <p key={i} className="soft">{tr`Until ${when(c, h.until)}: ${h.text}`}</p>)}</details>}
              </div>
              {(r.status === "active" ? <div className="actions">
                <span className="hint" aria-hidden="true"><Icon name="pencil" /></span>
                <button className="icon" title={tr`Delete this rule`} aria-label={tr`Delete rule ${r.number}`} onClick={async () => { if (await set(r, "retired")) setRemoved([...removed, r.number]); }}><Icon name="trash" /></button>
              </div> : <button className="btn" onClick={() => set(r, "active")}>{tr`Use it again`}</button>)}
            </li>
          );
        })}
      </ol>
      {!active.length && editing !== 0 && <p className="soft">{tr`There are no rules in use.`}</p>}
      {gone.length > 0 && !old && <button className="link" onClick={() => setOld(true)}>{tr`Show ${gone.length} deleted or declined`}</button>}
    </div>
  );
}

export function Forum({ id }: { id?: string }) {
  const { c, act, open } = useOffice();
  const [text, setText] = useState("");
  useEffect(() => { if (id) document.getElementById(`message-${id}`)?.scrollIntoView({ block: "center" }); }, [id]);
  return (
    <div className="page narrow">
      <div><h2>{tr`Forum`}</h2><p className="soft">{tr`Every employee reads the latest ${FORUM_READ} messages before working.`}</p></div>
      <form className="say" onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "post", text })) setText(""); }}>
        <Write rows={2} required value={text} onText={(text) => setText(text)} aria-label={tr`Your message`} placeholder={tr`Tell everyone something`} />
        <button className="btn main">{tr`Post`}</button>
      </form>
      <div className="messages">
        {c.posts.map((p) => {
          const made = c.rules.find((r) => r.post === p.id && r.status === "active");
          const rule = ruleFrom(p);
          return (
            <article key={p.id} id={`message-${p.id}`} className={`post ${p.id === id ? "on" : ""}`}><Who c={c} id={p.by} size={44} />
              <div>
                <p className="from"><b>{nameOf(c, p.by)}</b> <small>{when(c, p.at)}</small></p>
                <Text>{p.text}</Text>
                {made ? <button className="torule made" onClick={() => open(`rules/${made.number}`)}><span>{made.text !== p.text && made.text}</span><b>{tr`Rule ${made.number}`}</b></button>
                  : <div className="torule"><span>{p.rule && rule.text}{!rule.everyone && <small> {tr`Only for ${nameOf(c, p.by)}`}</small>}</span>
                    <button className="btn" onClick={() => act({ type: "makeRule", post: p.id })}>{tr`Make this a rule`}</button></div>}
              </div>
            </article>
          );
        })}
      </div>
      {!c.posts.length && <p className="soft">{tr`Nobody has written yet. Employees write here when they learn something that helps the others.`}</p>}
    </div>
  );
}

/** The last thing in Settings: deletes this company for good. */
function DangerZone({ id }: { id: string }) {
  const { c } = useOffice();
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { if (asking) box.current?.focus(); }, [asking]); // An open window takes the focus first, so this comes after.
  const right = typed.trim() === c.name.trim();
  const jobs = c.runs.filter((r) => r.status === "working").length;
  const close = () => { setAsking(false); setTyped(""); setState({}); };
  return (
    <section className="danger" aria-labelledby="danger">
      <h3 id="danger">{tr`Danger zone`}</h3>
      <div><span><b>{tr`Delete this company`}</b><small>{tr`Deletes ${c.name} for good. You can’t get it back.`}</small></span><button type="button" className="btn" onClick={() => setAsking(true)}>{tr`Delete company`}</button></div>
      {asking && <Dialog title={tr`Delete ${c.name}?`} onClose={close}>
        <form onSubmit={async (e) => {
          e.preventDefault(); setState({ busy: true });
          try { await call(`companies/${id}/delete`, { name: typed }); localStorage.removeItem(`forum-${id}`); location.hash = ""; } catch (x) { setState({ error: (x as Error).message }); }
        }}>
          <p>{tr`This deletes the ${c.employees.length === 1 ? tr`employee` : tr`${c.employees.length} employees`}, all jobs, routines, rules, plans, reports and forum messages. The app also forgets the keys of the tools you connected here.`}{jobs > 0 && <b> {tr`${jobs === 1 ? tr`One piece of work is` : tr`${jobs} pieces of work are`} running now and will stop.`}</b>}</p>
          <p><b>{tr`There is no copy, so you can’t get it back.`}</b> {tr`Your other companies and the data inside your tools stay as they are.`}</p>
          <Field label={tr`Type “${c.name}” to confirm`}><input ref={box} autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} /></Field>
          {state.error && <p role="alert">{state.error}</p>}
          <div className="row"><button className="btn red" disabled={!right || state.busy}>{tr`Delete this company for good`}</button><button type="button" className="btn" onClick={close}>{tr`Keep it`}</button></div>
        </form>
      </Dialog>}
    </section>
  );
}

export function Settings({ id, home, onKey }: { id: string; home: Home; onKey: () => void }) {
  const { practice } = home;
  const { c, act, open } = useOffice();
  const about = useAbout();
  const [s, set] = useState({ name: c.name, language: c.language, dailyLimitUsd: c.dailyLimitUsd, approveRules: c.approveRules, ai: c.ai, leadAi: c.leadAi });
  const [saved, setSaved] = useState(false);
  const change = (x: Partial<typeof s>) => { set({ ...s, ...x }); setSaved(false); };
  return (
    <div className="page narrow">
      <h2>{tr`Settings`}</h2>
      <Field label={tr`Language of the app`} hint={tr`Only for you. Below, you choose what your team writes in.`}><LanguageSelect /></Field>
      <form onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "saveCompany", changes: s })) setSaved(true); }}>
        <Field label={tr`Company name`}><input required value={s.name} onChange={(e) => change({ name: e.target.value })} /></Field>
        <div className="field"><span>{tr`What every employee should know`}</span><AboutButton about={about} more={<Pictures />} className="knows"><span><b>{tr`About ${c.name}`}</b><small>{about.text}</small></span><em>{tr`Read or edit`}</em></AboutButton></div>
        <Field label={tr`Language they write in`}><TeamLanguage value={s.language} onChange={(language) => change({ language })} /></Field>
        <Field label={tr`Most to spend in a day (US$)`} hint={tr`No work starts if it could pass this limit. Costs are estimates, so also set a limit where you created the key.`}><input type="number" min={0.1} max={100} step={0.1} required value={s.dailyLimitUsd} onChange={(e) => change({ dailyLimitUsd: +e.target.value })} /></Field>
        <Choice label={tr`When an employee’s message could be a rule`} value={s.approveRules ? "ask" : "auto"} onChange={(v) => change({ approveRules: v === "ask" })}
          options={[["ask", tr`I decide`, tr`You press “Make this a rule” on the message.`], ["auto", tr`Use it right away`, tr`The team learns faster, but a bad rule can spread before you see it.`]]} />
        <AiChoice value={s} leads={leaders(c).length > 0} onChange={change} />
        <div className="row"><button className="btn main">{tr`Save`}</button>{saved && <span role="status">{tr`Saved`}</span>}</div>
      </form>
      <YourEmail />
      {!practice && <><h3>{tr`Your AI accounts`}</h3><p className="soft">{tr`One is enough. Keys stay in a file on this computer and are never shown here.`}</p><ConnectAi home={home} onChange={onKey} /></>}
      <h3>{tr`Connections`}</h3><p className="soft">{tr`Give employees PostHog, Gmail, a database or another tool to work with.`}</p><div className="row"><button className="btn" onClick={() => open("connections")}>{tr`Open Connections`}</button></div>
      <DangerZone id={id} />
    </div>
  );
}

