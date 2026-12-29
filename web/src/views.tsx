// The screens of a company.
import { useEffect, useState } from "react";
import { atWork, costOf, FORUM_READ, handOver, inbox, leaders, links, moveUnder, overLimit, planOf, reports, ruleFrom, rulesFor, toRead, type Ai, type Employee, type Job, type Rule, type Run, type Structure, usualCost } from "../../shared/model.ts";
import { useAbout, call, useOffice } from "./api.ts";
import { Kind, OrgChart, STRUCTURES } from "./chart.tsx";
import { ANY_WEEK } from "../../shared/plan.ts";
import { missing, toolName } from "../../shared/connections.ts";
import { needsText, readsText, waitingFor as waitingTools } from "./connections.tsx";
import { AboutButton, EmployeeForm, JobForm, newEmployee, newJob, RuleEditor } from "./editors.tsx";
import { NewManager, NobodyToManage, type Takes } from "./managers.tsx";
import { activityText } from "../../shared/log.ts";
import { Choice, colorOf, Dialog, Face, Field, Icon, LEVELS, nameOf, team, Text, usd, when, Who } from "./parts.tsx";
import { RoutinesOf } from "./routines.tsx";
import { YourEmail } from "./email.tsx";
import { Write } from "./voice.tsx";
import { BuildTeam } from "./wants.tsx";
import { Plans } from "./plan.tsx";
import { startedBy, statusOf, waitingFor } from "./run.tsx";

/** Starts a job, and first asks for what it needs. */
export function StartButton({ job, small }: { job: Job; small?: boolean }) {
  const { c, act, live, open } = useOffice();
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  useEffect(() => { if (sent) { const t = setTimeout(() => setSent(false), 2500); return () => clearTimeout(t); } }, [sent]);
  if (!live) return null;
  // A leader starts with a plan, and nobody works before the person said yes to it.
  if (leaders(c).includes(job.employee) && planOf(c, job.employee)?.id === job.id) {
    if (c.plans.some((p) => p.status === "working" || p.status === "ready")) return <button className="btn main" onClick={() => open("board")}>See the plan</button>;
    // One click is enough. Who wants something special writes it on the board.
    return <button className="btn main" disabled={sent} onClick={async () => { setSent(true); if (await act({ type: "plan", by: job.employee })) open("board"); }}>{ANY_WEEK}</button>;
  }
  const [waits] = missing(c, job);
  if (waits) return <button className="btn" onClick={() => open(`connections/${waits}`)}>Connect</button>;
  const go = async (request = "") => { const r = await act({ type: "run", job: job.id, request }); if (r) { setAsking(false); setText(""); setSent(true); } };
  return (
    <>
      <button className={`btn ${small ? "" : "main"}`} disabled={sent} onClick={() => (job.ask ? setAsking(true) : go())}>{sent ? "Sent" : "Start"}</button>
      {asking && <Dialog title={job.title} onClose={() => setAsking(false)}>
        <form onSubmit={(e) => { e.preventDefault(); go(text); }}>
          <Field label={job.ask!}><Write autoFocus required rows={5} value={text} onText={(text) => setText(text)} /></Field>
          <div className="row"><button className="btn main">Start</button><button type="button" className="btn" onClick={() => { setAsking(false); open("board"); }}>Go to the board</button></div>
        </form>
      </Dialog>}
    </>
  );
}

/** A manager has no jobs. The person asks them for anything, and they plan and give out the work. */
function Manages({ e, onPlan }: { e: Employee; onPlan: (job: Job) => void }) {
  const { c, act, live } = useOffice();
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  const plan = planOf(c, e.id);
  const people = reports(c, e.id).map((id) => nameOf(c, id));
  if (!plan) return null;
  return (
    <>
      <h3>Manages</h3>
      <p>{people.length ? new Intl.ListFormat("en").format(people) : "Nobody yet"}</p>
      <p className="soft">Managers don’t have jobs. {e.name} plans, gives work to the team and checks it.</p>
      {live && <form className="composer askbox" onSubmit={async (x) => { x.preventDefault(); if (await act({ type: "run", job: plan.id, request: text.trim() })) { setText(""); setSent(true); } }}>
        <Write required rows={3} value={text} aria-label={`Ask ${e.name} for something`} placeholder={`Ask ${e.name} for something. For example: prepare next week’s posts.`} onText={(t) => { setText(t); setSent(false); }} />
        <div className="tools"><button className="btn main">Ask {e.name}</button>{sent && <small role="status">Sent. You can follow it on the board.</small>}</div>
      </form>}
      <div className="job">
        <div><b>Plan the work</b><small>Nobody starts before your yes</small></div>
        <div className="row">{live && <button className="link" onClick={() => onPlan(plan)}>Edit</button>}<StartButton job={plan} /></div>
      </div>
    </>
  );
}

export function Team({ arrived = [] }: { /** Work that landed in the inbox a moment ago. */ arrived?: Run[] }) {
  const { c, act, live, open, now, connected = false } = useOffice();
  const about = useAbout();
  const [chosen, choose] = useState(links(c)[0]?.[1]);
  const [edit, setEdit] = useState<{ employee?: Employee; job?: Job; structure?: boolean; build?: boolean }>({});
  const working = [...c.runs.filter((r) => r.status === "working").map(atWork), ...c.plans.filter((p) => p.status === "working").map((p) => p.by)];
  // Whoever finished something keeps a tick until the person reads it.
  const ready = [...new Set(toRead(c).map((r) => r.employee))];
  const recent = (iso?: string) => !!iso && +now - +new Date(iso) < 12000 && +now >= +new Date(iso);
  const moving = [
    ...c.runs.filter((r) => r.kind === "job" && r.trigger.by !== "schedule" && (r.status === "working" || recent(r.createdAt))).map((r): [string, string] => (r.checking ? [r.employee, r.checking] : r.redo && r.review?.asked && r.status === "working" ? [r.review.by, r.employee] : [r.trigger.employee ?? "you", r.employee])),
    ...c.runs.filter((r) => recent(r.waiting?.at)).map((r): [string, string] => [r.employee, "you"]),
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
      <section className="stage" aria-label="Org chart">
        {live && <div className="stagebar">
          <button className="icon plain" title={`How the team works together: ${STRUCTURES.find(([s]) => s === c.structure)?.[1]}`} aria-label="Change how the team works together" onClick={() => setEdit({ structure: true })}><Icon name="chart" /></button>
          <button className="btn small" onClick={() => setEdit({ build: true })}><Icon name="person" /> Grow the team</button>
        </div>}
        <OrgChart team={c} chosen={e?.id} onChoose={choose} onMove={live ? move : undefined} onYou={() => open("inbox")} needsYou={waiting} news={toRead(c).length} working={working} moving={moving} ready={ready} arriving={arrived.map((r) => [r.id, r.employee])} />
        {live && c.employees.length > 1 && <p className="soft tip">Drag someone onto a colleague to change who they report to.</p>}
        {live && stuck.length > 0 && <div className="first"><span><b>{waitingJobs === 1 ? "One job waits" : `${waitingJobs} jobs wait`} for a connection.</b> {new Intl.ListFormat("en").format(stuck.map((w) => toolName(c, w.id)))}.</span><button className="btn main" onClick={() => open("connections")}>Connect</button></div>}
        {live && !c.runs.length && first && !stuck.length && <div className="first"><span><b>Your team is ready.</b> {leaders(c).includes(first.employee) ? `${nameOf(c, first.employee)} can plan the first week with you.` : `Start with ${nameOf(c, first.employee)}: ${first.title.toLowerCase()}.`}</span><StartButton job={first} /></div>}
      </section>
      {e && <aside aria-label={e.name}>
        <div className="person"><Face e={e} size={60} working={working.includes(e.id)} /><div><h2><Kind key={e.id} team={c} id={e.id} size={20} />{e.name}</h2><p className="soft">{e.role}{e.leads && !/manager/i.test(e.role) ? ", manager" : ""}</p></div>
          {live && <button className="link" onClick={() => setEdit({ employee: e })}>Edit</button>}</div>
        <p className="bio">{e.instructions}</p>
        {live && <p className="soft note">Knows everything in <AboutButton about={about}>About {c.name}</AboutButton>{e.offline && ". Can’t use the internet"}</p>}
        {leading && <Manages key={e.id} e={e} onPlan={(job) => setEdit({ job })} />}
        {(!leading || jobs.length > 0) && <h3>{leading ? "Jobs to give away" : "Jobs"}</h3>}
        {leading && jobs.length > 0 && <p className="soft">These are from before. Choose “Edit” and give each one to an employee. Until then they still work.</p>}
        {jobs.map((j) => (
          <div className="job" key={j.id}>
            <div><b>{j.title}</b><small>{live && needsText(c, j) ? <em className="lacks">{needsText(c, j)}</em> : <>{LEVELS[j.autonomy][0]}{readsText(c, j) && `. ${readsText(c, j)}`}</>}{usualCost(c, j) !== undefined && `. Usually ${usd(usualCost(c, j)!)}`}</small></div>
            <div className="row">{live && <button className="link" onClick={() => setEdit({ job: j })}>Edit</button>}<StartButton job={j} /></div>
          </div>
        ))}
        {live && !leading && <button className="btn" onClick={() => setEdit({ job: newJob(e.id) })}>Add a job</button>}
        <RoutinesOf id={e.id} />
        <h3>Latest work</h3>
        {past.length ? <div className="past">{past.slice(0, all ? 100 : 5).map((r) => (
          <button key={r.id} onClick={() => open(`work/${r.id}`)}><span><b>{r.title}</b><small>{when(c, r.createdAt)}. {startedBy(c, r)}</small></span><em className={r.status}>{statusOf(r)}</em></button>
        ))}</div> : <p className="soft">Nothing yet. What {e.name} does appears here, with every step and rule behind it.</p>}
        {past.length > 5 && !all && <button className="link" onClick={() => setAll(true)}>Show all {past.length}</button>}
        <h3>Rules {e.name} follows</h3>
        <div className="row">{rulesFor(c, e.id).map((r) => <button key={r.number} className="num" title={r.text} onClick={() => open(`rules/${r.number}`)}>Rule {r.number}</button>)}</div>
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
      {live && <NobodyToManage team={c} onEmployee={(id) => act({ type: "saveEmployee", employee: { ...c.employees.find((x) => x.id === id)!, leads: false } })} />}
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
    <Dialog title="How your team works together" onClose={onClose} wide>
      {asking && <NewManager before={c} after={after} who={who} onClose={() => setAsking(false)} onConfirm={save} />}
      <StructurePicker employees={c.employees} value={t} onChange={set} />
      <p className="soft">The app follows this chart. Employees can only give work to the people they’re connected to. To add a manager, drag someone onto a colleague in the org chart.</p>
      <div className="row"><button className="btn main" onClick={() => (who.length ? setAsking(true) : save())}>Use this structure</button></div>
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
        <Choice label="Structure" value={value.structure} options={possible} onChange={pick} />
        {value.structure === "director" && select("Director", "director")}
        {(value.structure === "coordinator" || value.structure === "director") && select("Coordinator", "coordinator")}
      </div>
      <OrgChart team={{ ...value, employees }} onMove={onMove} small />
    </div>
  );
}

export function Board({ item }: { item?: string }) {
  const { c, open, now } = useOffice();
  const columns: [string, Run["status"][]][] = [["Up next", ["next"]], ["Working", ["working"]], ["Needs you", ["waiting"]], ["Done", ["done", "failed", "stopped"]]];
  return (
    <><Plans by={item?.startsWith("plan-") ? item.slice(5) : undefined} />
    <div className="board">
      {columns.map(([name, statuses]) => {
        const runs = c.runs.filter((r) => statuses.includes(r.status)).slice(0, name === "Done" ? 25 : 100);
        return (
          <section key={name} className={`col ${name === "Needs you" ? "me" : ""}`} aria-label={name}>
            <h2><span>{name}</span><span>{runs.length}</span></h2>
            {runs.map((r) => {
              const e = c.employees.find((x) => x.id === r.employee);
              return (
                <button key={r.id} className={`card ${r.status}`} style={{ "--c": colorOf(e) } as React.CSSProperties} onClick={() => open(r.status === "waiting" ? `inbox/${r.id}` : `work/${r.id}`)}>
                  <Face e={r.checking ? c.employees.find((x) => x.id === r.checking) : e} size={34} working={r.status === "working"} />
                  <span><b>{r.title}</b><small>{nameOf(c, r.employee)}. {startedBy(c, r)}</small></span>
                  {r.activity.some((a) => a.kind === "step") && <span className="bars" aria-hidden="true">{r.activity.filter((a) => a.kind === "step").map((_, i) => <i key={i} />)}</span>}
                  <small className="state">{
                    r.status === "working" ? (r.activity.length ? activityText(r.activity.at(-1)!) : "Getting started")
                      : r.status === "waiting" ? waitingFor(c, r)
                        : r.status === "next" ? (overLimit(c, r, now) ? "Today’s money is used up" : `Waiting for ${nameOf(c, r.employee)}`)
                          : r.status === "failed" ? "Couldn’t finish" : r.status === "stopped" ? `Stopped by you, ${usd(costOf(r))}` : `${when(c, r.finishedAt!)}, ${usd(costOf(r))}`}</small>
                </button>
              );
            })}
            {!runs.length && <p className="soft none">{{ "Up next": "Nothing in line", Working: "Everyone is free", "Needs you": "Nothing needs you", Done: "No finished work yet" }[name]}</p>}
          </section>
        );
      })}
    </div></>
  );
}

export function Rules({ number }: { number?: number }) {
  const { c, act, live, open } = useOffice();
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
      <div className="title"><div><h2>Rulebook</h2><p className="soft">Employees read their rules before every job. When a rule decides something, you see its number.</p></div>
        {live && <button className="btn main" onClick={() => setEditing(0)}>Write a rule</button>}</div>
      <ol className="rules">
        {editing === 0 && <li className="editing"><b><Icon name="plus" size={28} /></b><RuleEditor employees={c.employees} onClose={() => setEditing(undefined)} onSave={async (v) => { if (await act({ type: "saveRule", ...v })) setEditing(undefined); }} /></li>}
        {show.map((r) => {
          const used = uses(r.number);
          if (r.status !== "active" && removed.includes(r.number)) return (
            <li key={r.number} className="removed" role="status"><b>{r.number}</b><p>Rule {r.number} was deleted. Nobody follows it anymore.</p>
              <button className="btn" onClick={async () => { if (await set(r, "active")) setRemoved(removed.filter((n) => n !== r.number)); }}>Undo</button></li>
          );
          if (editing === r.number) return (
            <li key={r.number} id={`rule-${r.number}`} className="editing"><b>{r.number}</b>
              <RuleEditor rule={r} employees={c.employees} onClose={() => setEditing(undefined)} onSave={async (v) => { if (await act({ type: "saveRule", number: r.number, status: "active", ...v })) setEditing(undefined); }} /></li>
          );
          const text = <><span className="ruletext">{r.text}</span><small>{team(c, r.appliesTo)}. {r.by === "you" ? "Written by you" : `Proposed by ${nameOf(c, r.by)}`}{r.status === "retired" ? ". Deleted" : r.status === "declined" ? ". You declined it" : ""}</small></>;
          return (
            <li key={r.number} id={`rule-${r.number}`} className={`${r.number === number ? "on" : ""} ${r.status !== "active" ? "off" : live ? "editable" : ""}`}>
              <b>{r.number}</b>
              <div>
                {live && r.status === "active" ? <button className="open" onClick={() => setEditing(r.number)} aria-label={`Edit rule ${r.number}: ${r.text}`}>{text}</button> : <div className="open">{text}</div>}
                {used.length > 0 && <details><summary>Decided something in {used.length} {used.length === 1 ? "job" : "jobs"}</summary>{used.slice(0, 8).map((u) => <button key={u.id} className="link" onClick={() => open(`work/${u.id}`)}>{u.title}, {when(c, u.createdAt)}</button>)}</details>}
                {r.history.length > 0 && <details><summary>Earlier versions</summary>{r.history.map((h, i) => <p key={i} className="soft">Until {when(c, h.until)}: {h.text}</p>)}</details>}
              </div>
              {live && (r.status === "active" ? <div className="actions">
                <span className="hint" aria-hidden="true"><Icon name="pencil" /></span>
                <button className="icon" title="Delete this rule" aria-label={`Delete rule ${r.number}`} onClick={async () => { if (await set(r, "retired")) setRemoved([...removed, r.number]); }}><Icon name="trash" /></button>
              </div> : <button className="btn" onClick={() => set(r, "active")}>Use it again</button>)}
            </li>
          );
        })}
      </ol>
      {!active.length && editing !== 0 && <p className="soft">There are no rules in use.</p>}
      {gone.length > 0 && !old && <button className="link" onClick={() => setOld(true)}>Show {gone.length} deleted or declined</button>}
    </div>
  );
}

export function Forum({ id }: { id?: string }) {
  const { c, act, live, open } = useOffice();
  const [text, setText] = useState("");
  useEffect(() => { if (id) document.getElementById(`message-${id}`)?.scrollIntoView({ block: "center" }); }, [id]);
  return (
    <div className="page narrow">
      <div><h2>Forum</h2><p className="soft">Every employee reads the latest {FORUM_READ} messages before working.</p></div>
      {live && <form className="say" onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "post", text })) setText(""); }}>
        <Write rows={2} required value={text} onText={(text) => setText(text)} aria-label="Your message" placeholder="Tell everyone something" />
        <button className="btn main">Post</button>
      </form>}
      <div className="messages">
        {c.posts.map((p) => {
          const made = c.rules.find((r) => r.post === p.id && r.status === "active");
          const rule = ruleFrom(p);
          return (
            <article key={p.id} id={`message-${p.id}`} className={`post ${p.id === id ? "on" : ""}`}><Who c={c} id={p.by} size={44} />
              <div>
                <p className="from"><b>{nameOf(c, p.by)}</b> <small>{when(c, p.at)}</small></p>
                <Text>{p.text}</Text>
                {made ? <button className="torule made" onClick={() => open(`rules/${made.number}`)}><span>{made.text !== p.text && made.text}</span><b>Rule {made.number}</b></button>
                  : live && <div className="torule"><span>{p.rule && rule.text}{!rule.everyone && <small> Only for {nameOf(c, p.by)}</small>}</span>
                    <button className="btn" onClick={() => act({ type: "makeRule", post: p.id })}>Make this a rule</button></div>}
              </div>
            </article>
          );
        })}
      </div>
      {!c.posts.length && <div className="empty"><p>Nobody has written yet. Employees write here when they learn something that helps the others.</p></div>}
    </div>
  );
}

/** The last thing in Settings: deletes this company for good. */
function DangerZone({ id }: { id: string }) {
  const { c } = useOffice();
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  const right = typed.trim() === c.name.trim();
  const jobs = c.runs.filter((r) => r.status === "working").length;
  const close = () => { setAsking(false); setTyped(""); setState({}); };
  return (
    <section className="danger" aria-labelledby="danger">
      <h3 id="danger">Danger zone</h3>
      <div><span><b>Delete this company</b><small>Deletes {c.name} for good. You can’t get it back.</small></span><button type="button" className="btn" onClick={() => setAsking(true)}>Delete company</button></div>
      {asking && <Dialog title={`Delete ${c.name}?`} onClose={close}>
        <form onSubmit={async (e) => {
          e.preventDefault(); setState({ busy: true });
          try { await call(`companies/${id}/delete`, { name: typed }); localStorage.removeItem(`forum-${id}`); location.hash = ""; } catch (x) { setState({ error: (x as Error).message }); }
        }}>
          <p>This deletes the {c.employees.length === 1 ? "employee" : `${c.employees.length} employees`}, all jobs, routines, rules, plans, reports, forum messages and recordings. The app also forgets the keys of the tools you connected here.{jobs > 0 && <b> {jobs === 1 ? "One piece of work is" : `${jobs} pieces of work are`} running now and will stop.</b>}</p>
          <p><b>There is no copy, so you can’t get it back.</b> Your other companies and the data inside your tools stay as they are.</p>
          <Field label={`Type “${c.name}” to confirm`}><input autoFocus autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} /></Field>
          {state.error && <p role="alert">{state.error}</p>}
          <div className="row"><button className="btn red" disabled={!right || state.busy}>Delete this company for good</button><button type="button" className="btn" onClick={close}>Keep it</button></div>
        </form>
      </Dialog>}
    </section>
  );
}

export function Settings({ id, practice, onKey }: { id: string; practice: boolean; onKey: () => void }) {
  const { c, act, open, recording, recorded } = useOffice();
  const about = useAbout();
  const [s, set] = useState({ name: c.name, language: c.language, dailyLimitUsd: c.dailyLimitUsd, approveRules: c.approveRules, ai: c.ai, leadAi: c.leadAi });
  const lead = leaders(c);
  const [saved, setSaved] = useState(false);
  const change = (x: Partial<typeof s>) => { set({ ...s, ...x }); setSaved(false); };
  return (
    <div className="page narrow">
      <h2>Settings</h2>
      <form onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "saveCompany", changes: s })) setSaved(true); }}>
        <Field label="Company name"><input required value={s.name} onChange={(e) => change({ name: e.target.value })} /></Field>
        <div className="field"><span>What every employee should know</span><AboutButton about={about} className="knows"><span><b>About {c.name}</b><small>{about.text}</small></span><em>Read or edit</em></AboutButton></div>
        <Field label="Language they write in"><input value={s.language} onChange={(e) => change({ language: e.target.value })} /></Field>
        <Field label="Most to spend in a day (US$)" hint="No work starts if it could pass this limit. Costs are estimates, so also set a limit in the Claude Console."><input type="number" min={0.1} max={100} step={0.1} required value={s.dailyLimitUsd} onChange={(e) => change({ dailyLimitUsd: +e.target.value })} /></Field>
        <Choice label="When an employee’s message could be a rule" value={s.approveRules ? "ask" : "auto"} onChange={(v) => change({ approveRules: v === "ask" })}
          options={[["ask", "I decide", "You press “Make this a rule” on the message."], ["auto", "Use it right away", "The team learns faster, but a bad rule can spread before you see it."]]} />
        <Choice label={lead.length ? "Which AI the employees use" : "Which AI does the work"} value={s.ai} onChange={(ai) => change({ ai })}
          options={[["claude", "Claude Sonnet", "Better work, at a higher price."], ["deepseek", "DeepSeek", "About 7 to 17 times cheaper than Sonnet for each word. It doesn’t promise to keep what you send out of its training. Jobs that read your database or a connected tool stay on Claude, but a colleague on DeepSeek can still read their reports."]]} />
        {lead.length > 0 && <Choice label={`Which AI ${lead.map((e) => nameOf(c, e)).join(" and ")} ${lead.length > 1 ? "use" : "uses"} to lead the team`} value={s.leadAi} onChange={(leadAi) => change({ leadAi })}
          options={[["claude", "Claude Sonnet", "Plans the day and checks everyone’s work well. A good balance."], ["opus", "Claude Opus", "The strongest, at twice the price of Sonnet."], ["deepseek", "DeepSeek", "The cheapest."]]} />}
        <div className="row"><button className="btn main">Save</button>{saved && <span role="status">Saved</span>}</div>
      </form>
      <YourEmail />
      {!practice && <><h3>Keys</h3><p className="soft">They’re kept in a file on this computer and never shown here.</p><KeyForm onSaved={onKey} />
        <KeyForm ai="deepseek" onSaved={onKey} /><p className="soft">Without a DeepSeek key, everyone uses Claude Sonnet. Create one on the <a href="https://platform.deepseek.com" target="_blank" rel="noreferrer">DeepSeek platform</a> and add a small credit there.</p></>}
      <h3>Connections</h3><p className="soft">PostHog, Gmail, a database and other tools have their own page now.</p><div className="row"><button className="btn" onClick={() => open("connections")}>Open Connections</button></div>
      <h3>Record a day</h3>
      <p className="soft">Records everything your team does, so other people can replay it on a web page without spending anything. The page would show your company’s description, rules and work.{(c.database || c.connections.length > 0) && " That includes reports about your connected tools."}</p>
      <div className="row"><button className="btn" onClick={() => act({ type: "record", on: !recording })}>{recording ? "Stop recording" : recorded ? "Record a new day" : "Start recording"}</button>
        {recording ? <span>Recording now</span> : recorded && <span className="soft">You have a recording. Starting again replaces it.</span>}</div>
      <DangerZone id={id} />
    </div>
  );
}

export function KeyForm({ ai = "claude", onSaved }: { ai?: Ai; onSaved?: () => void }) {
  const name = ai === "claude" ? "Anthropic" : "DeepSeek";
  const [key, setKey] = useState("");
  const [state, setState] = useState("");
  return (
    <form className="row keyform" onSubmit={async (e) => {
      e.preventDefault();
      try { await call("key", { key, ai }); setKey(""); setState("Saved"); onSaved?.(); } catch (x) { setState((x as Error).message); }
    }}>
      <input type="password" autoComplete="off" required aria-label={`${name} key`} placeholder={`${name} key, ${ai === "claude" ? "sk-ant-…" : "sk-…"}`} value={key} onChange={(e) => setKey(e.target.value)} />
      <button className="btn">Save key</button>{state && <span role="status">{state}</span>}
    </form>
  );
}
