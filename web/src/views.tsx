// The screens of a company.
import { useEffect, useState } from "react";
import { costOf, inbox, links, MODELS, overLimit, rulesFor, type Employee, type Job, type Rule, type Run, type Structure } from "../../shared/model.ts";
import { call, useOffice } from "./api.ts";
import { OrgChart, STRUCTURES } from "./chart.tsx";
import { EmployeeForm, JobForm, newEmployee, newJob, RuleEditor } from "./editors.tsx";
import { activityText } from "../../shared/log.ts";
import { Choice, colorOf, Dialog, Face, Field, Icon, LEVELS, nameOf, team, Text, usd, when, Who } from "./parts.tsx";
import { Answer, startedBy, statusOf, waitingFor } from "./run.tsx";

/** Starts a job, and first asks for what it needs. */
export function StartButton({ job, small }: { job: Job; small?: boolean }) {
  const { act, live, open } = useOffice();
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  useEffect(() => { if (sent) { const t = setTimeout(() => setSent(false), 2500); return () => clearTimeout(t); } }, [sent]);
  if (!live) return null;
  const go = async (request = "") => { const r = await act({ type: "run", job: job.id, request }); if (r) { setAsking(false); setText(""); setSent(true); } };
  return (
    <>
      <button className={`btn ${small ? "" : "main"}`} disabled={sent} onClick={() => (job.ask ? setAsking(true) : go())}>{sent ? "Sent" : "Start"}</button>
      {asking && <Dialog title={job.title} onClose={() => setAsking(false)}>
        <form onSubmit={(e) => { e.preventDefault(); go(text); }}>
          <Field label={job.ask!}><textarea autoFocus required rows={5} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <div className="row"><button className="btn main">Start</button><button type="button" className="btn" onClick={() => { setAsking(false); open("board"); }}>Go to the board</button></div>
        </form>
      </Dialog>}
    </>
  );
}

export function Team() {
  const { c, act, live, open, now } = useOffice();
  const [chosen, choose] = useState(links(c)[0]?.[1]);
  const [edit, setEdit] = useState<{ employee?: Employee; job?: Job; structure?: boolean }>({});
  const working = c.runs.filter((r) => r.status === "working").map((r) => r.employee);
  const recent = (iso?: string) => !!iso && +now - +new Date(iso) < 12000 && +now >= +new Date(iso);
  const moving = [
    ...c.runs.filter((r) => r.kind === "job" && r.trigger.by !== "schedule" && (r.status === "working" || recent(r.createdAt))).map((r): [string, string] => [r.trigger.employee ?? "you", r.employee]),
    ...c.runs.filter((r) => recent(r.waiting?.at)).map((r): [string, string] => [r.employee, "you"]),
  ].filter(([a, b], i, all) => all.findIndex(([x, y]) => x === a && y === b) === i);
  const e = c.employees.find((x) => x.id === chosen) ?? c.employees[0];
  const [all, setAll] = useState(false);
  useEffect(() => setAll(false), [chosen]);
  const past = c.runs.filter((r) => r.employee === e?.id && r.kind === "job");
  const waiting = inbox(c).length;
  const entry = links(c).filter(([a]) => a === "you").map(([, b]) => b);
  const first = c.jobs.find((j) => entry.includes(j.employee) && /plan/i.test(j.title)) ?? c.jobs.find((j) => entry.includes(j.employee)) ?? c.jobs[0];
  return (
    <div className="teamview">
      <section className="stage" aria-label="Org chart">
        <OrgChart team={c} chosen={e?.id} onChoose={choose} onYou={() => open("inbox")} needsYou={waiting} working={working} moving={moving} />
        {live && !c.runs.length && first && <div className="first"><span><b>Your team is ready.</b> Give {nameOf(c, first.employee)} the first job: {first.title.toLowerCase()}.</span><StartButton job={first} /></div>}
        {live && <div className="row stagebar">
          <button className="btn" onClick={() => setEdit({ structure: true })}>{STRUCTURES.find(([s]) => s === c.structure)?.[1]}. Change</button>
          <button className="btn" onClick={() => setEdit({ employee: newEmployee(c.employees.length) })}>Add an employee</button>
        </div>}
      </section>
      {e && <aside aria-label={e.name}>
        <div className="person"><Face e={e} size={60} working={working.includes(e.id)} /><div><h2>{e.name}</h2><p className="soft">{e.role}</p></div>
          {live && <button className="link" onClick={() => setEdit({ employee: e })}>Edit</button>}</div>
        <p className="bio">{e.instructions}</p>
        <h3>Jobs</h3>
        {c.jobs.filter((j) => j.employee === e.id).map((j) => (
          <div className="job" key={j.id}>
            <div><b>{j.title}</b><small>{LEVELS[j.autonomy][0]}{j.schedule?.on ? `. Routine at ${j.schedule.time}` : ""}</small></div>
            <div className="row">{live && <button className="link" onClick={() => setEdit({ job: j })}>Edit</button>}<StartButton job={j} /></div>
          </div>
        ))}
        {live && <button className="btn" onClick={() => setEdit({ job: newJob(e.id) })}>Add a job</button>}
        <h3>Latest work</h3>
        {past.length ? <div className="past">{past.slice(0, all ? 100 : 5).map((r) => (
          <button key={r.id} onClick={() => open(`work/${r.id}`)}><span><b>{r.title}</b><small>{when(c, r.createdAt)}. {startedBy(c, r)}</small></span><em className={r.status}>{statusOf(r)}</em></button>
        ))}</div> : <p className="soft">Nothing yet. What {e.name} does appears here, with every step and rule behind it.</p>}
        {past.length > 5 && !all && <button className="link" onClick={() => setAll(true)}>Show all {past.length}</button>}
        <h3>Rules {e.name} follows</h3>
        <div className="row">{rulesFor(c, e.id).map((r) => <button key={r.number} className="num" title={r.text} onClick={() => open(`rules/${r.number}`)}>Rule {r.number}</button>)}</div>
      </aside>}
      {edit.employee && <EmployeeForm value={edit.employee} onClose={() => setEdit({})}
        onSave={async (employee) => { const r = await act({ type: "saveEmployee", employee }); if (r) { setEdit({}); choose(r.result); } }}
        onRemove={edit.employee.id ? async () => { if (await act({ type: "removeEmployee", id: edit.employee!.id })) setEdit({}); } : undefined} />}
      {edit.job && <JobForm value={edit.job} employees={c.employees} onClose={() => setEdit({})}
        onSave={async (job) => { if (await act({ type: "saveJob", job })) setEdit({}); }}
        onRemove={edit.job.id ? async () => { if (await act({ type: "removeJob", id: edit.job!.id })) setEdit({}); } : undefined} />}
      {edit.structure && <StructureDialog onClose={() => setEdit({})} />}
    </div>
  );
}

function StructureDialog({ onClose }: { onClose: () => void }) {
  const { c, act } = useOffice();
  const [t, set] = useState<Shape>({ structure: c.structure, coordinator: c.coordinator ?? c.employees[0]?.id, director: c.director });
  return (
    <Dialog title="How your team works together" onClose={onClose} wide>
      <StructurePicker employees={c.employees} value={t} onChange={set} />
      <p className="soft">The app follows this chart. Employees can only give work to the people they’re connected to.</p>
      <div className="row"><button className="btn main" onClick={async () => { if (await act({ type: "saveCompany", changes: t })) onClose(); }}>Use this structure</button></div>
    </Dialog>
  );
}
type Shape = { structure: Structure; coordinator?: string; director?: string };
export function StructurePicker({ employees, value, onChange }: { employees: Employee[]; value: Shape; onChange: (t: Shape) => void }) {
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
      <OrgChart team={{ employees, ...value }} small />
    </div>
  );
}

export function Board() {
  const { c, open, now } = useOffice();
  const columns: [string, Run["status"][]][] = [["Up next", ["next"]], ["Working", ["working"]], ["Needs you", ["waiting"]], ["Done", ["done", "failed", "stopped"]]];
  return (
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
                  <Face e={e} size={34} working={r.status === "working"} />
                  <span><b>{r.title}</b><small>{nameOf(c, r.employee)}. {startedBy(c, r)}</small></span>
                  {r.activity.some((a) => a.kind === "step") && <span className="bars" aria-hidden="true">{r.activity.filter((a) => a.kind === "step").map((_, i) => <i key={i} />)}</span>}
                  <small className="state">{
                    r.status === "working" ? (r.activity.length ? activityText(r.activity.at(-1)!) : "Getting started")
                      : r.status === "waiting" ? waitingFor(c, r)
                        : r.status === "next" ? (overLimit(c, r, now) ? "Today’s money is used up" : `Waiting for ${nameOf(c, r.employee)}`)
                          : r.status === "failed" ? "Couldn’t finish" : r.status === "stopped" ? "Cancelled" : `${when(c, r.finishedAt!)}, ${usd(costOf(r))}`}</small>
                </button>
              );
            })}
            {!runs.length && <p className="soft none">{{ "Up next": "Nothing in line", Working: "Everyone is free", "Needs you": "Nothing needs you", Done: "No finished work yet" }[name]}</p>}
          </section>
        );
      })}
    </div>
  );
}

export function Inbox({ id }: { id?: string }) {
  const { c, open } = useOffice();
  const items = inbox(c);
  const [last, setLast] = useState(id);
  useEffect(() => { if (id) setLast(id); }, [id]);
  const item = items.find((i) => i.id === (id ?? last)) ?? items[0];
  if (!item) return <div className="empty"><h2>Nothing needs you</h2><p>When an employee has a question or needs your yes, it appears here.</p><button className="btn" onClick={() => open("board")}>See what everyone is doing</button></div>;
  return (
    <div className="inbox">
      <nav aria-label="Waiting for you">
        {items.map((i) => (
          <button key={i.id} aria-current={i.id === item.id} onClick={() => open(`inbox/${i.id}`)}>
            <Who c={c} id={i.run?.employee ?? i.rule!.by} size={34} />
            <span><b>{i.run ? i.run.title : "New rule proposed"}</b><small>{i.run ? waitingFor(c, i.run) : `${nameOf(c, i.rule!.by)} suggests a rule`}</small></span>
          </button>
        ))}
      </nav>
      <section aria-live="polite">{item.run ? <InboxRun key={item.id} run={item.run} /> : <Proposal key={item.id} rule={item.rule!} />}</section>
    </div>
  );
}
function InboxRun({ run }: { run: Run }) {
  const { c, open } = useOffice();
  return (
    <>
      <h2>{waitingFor(c, run)}</h2>
      <p className="soft">{run.title}. {startedBy(c, run)}, {when(c, run.createdAt)}. <button className="link" onClick={() => open(`work/${run.id}`)}>Why it did it this way</button></p>
      {run.request && <blockquote><Text>{run.request}</Text></blockquote>}
      {run.waiting!.text && <div className="question"><Text>{run.waiting!.text}</Text></div>}
      {run.waiting!.kind === "human" && <Text>{run.instructions}</Text>}
      {run.draft && <article className="paper"><Text>{run.draft}</Text></article>}
      <Answer run={run} />
    </>
  );
}
function Proposal({ rule }: { rule: Rule }) {
  const { c, act, open, live } = useOffice();
  const [r, set] = useState({ text: rule.text, appliesTo: rule.appliesTo });
  const [editing, setEditing] = useState(false);
  const post = c.posts.find((p) => p.id === rule.post);
  const decide = (status: string) => act({ type: "saveRule", number: rule.number, ...r, status });
  return (
    <>
      <h2>{nameOf(c, rule.by)} suggests a new rule</h2>
      <div className="bigrule"><b>{rule.number}</b><div><p>{r.text}</p><small>For {team(c, r.appliesTo).toLowerCase() === "everyone" ? "everyone" : team(c, r.appliesTo)}</small></div></div>
      {post && <button className="link" onClick={() => open(`forum/${post.id}`)}>It came from the forum: {post.title}</button>}
      {editing && <RuleEditor rule={{ ...rule, ...r }} employees={c.employees} onClose={() => setEditing(false)} onSave={(v) => { set(v); setEditing(false); }} />}
      {live && !editing && <div className="row answer"><button className="btn main" onClick={() => decide("active")}>Approve this rule</button><button className="btn" onClick={() => setEditing(true)}>Edit it first</button><button className="btn quiet" onClick={() => decide("declined")}>No, thanks</button></div>}
    </>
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
  const [writing, setWriting] = useState(false);
  const [draft, setDraft] = useState({ title: "", text: "" });
  const [reply, setReply] = useState("");
  const [askTeam, setAskTeam] = useState(true);
  const post = c.posts.find((p) => p.id === id);
  if (post) {
    const typing = c.runs.filter((r) => r.kind === "discuss" && r.post === post.id && ["working", "next"].includes(r.status));
    const rules = c.rules.filter((r) => r.post === post.id);
    return (
      <div className="page narrow">
        <button className="link" onClick={() => open("forum")}>All posts</button>
        <article className="post first"><Who c={c} id={post.by} size={48} /><div><h2>{post.title}</h2><small>{nameOf(c, post.by)}, {when(c, post.at)}</small><Text>{post.text}</Text></div></article>
        {post.replies.map((r, i) => <article key={i} className="post"><Who c={c} id={r.by} size={40} /><div><b>{nameOf(c, r.by)}</b> <small>{when(c, r.at)}</small><Text>{r.text}</Text></div></article>)}
        {typing.map((r) => <p key={r.id} className="soft typing"><Who c={c} id={r.employee} size={28} />{nameOf(c, r.employee)} is writing an answer</p>)}
        {rules.map((r) => <button key={r.number} className="bigrule" onClick={() => open(r.status === "proposed" ? `inbox/rule-${r.number}` : `rules/${r.number}`)}><b>{r.number}</b><div><p>{r.text}</p><small>{{ proposed: "Proposed here. Waiting for your yes", active: "Born here. Now in the rulebook", declined: "Proposed here. You declined it", retired: "Born here. No longer in use" }[r.status]}</small></div></button>)}
        {live && <form className="answer" onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "reply", post: post.id, text: reply, askTeam })) setReply(""); }}>
          <textarea rows={3} required value={reply} onChange={(e) => setReply(e.target.value)} aria-label="Your answer" placeholder="Join the conversation" />
          <div className="row"><button className="btn main">Answer</button>{c.forumReplies > 0 && <label className="tick"><input type="checkbox" checked={askTeam} onChange={(e) => setAskTeam(e.target.checked)} />Ask the team to answer me</label>}</div>
        </form>}
      </div>
    );
  }
  return (
    <div className="page narrow">
      <div className="title"><div><h2>Forum</h2><p className="soft">Where your employees share what they learn. Good ideas become rules.</p></div>
        {live && <button className="btn main" onClick={() => setWriting(true)}>Write a post</button>}</div>
      {c.posts.map((p) => (
        <button key={p.id} className="post item" onClick={() => open(`forum/${p.id}`)}><Who c={c} id={p.by} size={44} />
          <span><b>{p.title}</b><span className="peek">{p.text}</span><small>{nameOf(c, p.by)}, {when(c, p.at)}. {p.replies.length} {p.replies.length === 1 ? "answer" : "answers"}{c.rules.some((r) => r.post === p.id) ? ". Led to a rule" : ""}</small></span></button>
      ))}
      {!c.posts.length && <div className="empty"><p>Nobody has posted yet. Employees post by themselves when they learn something that helps the others. You can also ask them something now, and see them discuss it.</p>{live && <button className="btn" onClick={() => { setDraft({ title: "What should we do better?", text: "Look at the work we’ve done so far. What is one thing we should change?" }); setWriting(true); }}>Ask the team what to improve</button>}</div>}
      {writing && <Dialog title="New post" onClose={() => setWriting(false)}>
        <form onSubmit={async (e) => { e.preventDefault(); const r = await act({ type: "post", ...draft }); if (r) { setWriting(false); setDraft({ title: "", text: "" }); open(`forum/${r.result}`); } }}>
          <Field label="Title"><input required maxLength={200} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
          <Field label="What do you want to discuss?"><textarea required rows={5} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} /></Field>
          <div className="row"><button className="btn main">Post</button>{c.forumReplies > 0 && <span className="soft">{Math.min(c.forumReplies, c.employees.length)} employees will answer</span>}</div>
        </form>
      </Dialog>}
    </div>
  );
}

export function Settings({ practice }: { practice: boolean }) {
  const { c, act, recording, recorded } = useOffice();
  const [s, set] = useState({ name: c.name, about: c.about, language: c.language, model: c.model, dailyLimitUsd: c.dailyLimitUsd, approveRules: c.approveRules, forumReplies: c.forumReplies });
  const [saved, setSaved] = useState(false);
  const change = (x: Partial<typeof s>) => { set({ ...s, ...x }); setSaved(false); };
  return (
    <div className="page narrow">
      <h2>Settings</h2>
      <form onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "saveCompany", changes: s })) setSaved(true); }}>
        <Field label="Company name"><input required value={s.name} onChange={(e) => change({ name: e.target.value })} /></Field>
        <Field label="What every employee should know" hint="What the company does, for whom, and the facts they need."><textarea rows={9} value={s.about} onChange={(e) => change({ about: e.target.value })} /></Field>
        <Field label="Language they write in"><input value={s.language} onChange={(e) => change({ language: e.target.value })} /></Field>
        <Field label="AI model"><select value={s.model} onChange={(e) => change({ model: e.target.value })}>{[...MODELS, ...(MODELS.some(([m]) => m === c.model) ? [] : [[c.model, c.model]])].map(([m, n]) => <option key={m} value={m}>{n}</option>)}</select></Field>
        <Field label="Most to spend in a day (US$)" hint="No work starts if it could pass this limit. Costs are estimates, so also set a limit in the Claude Console."><input type="number" min={0.1} max={100} step={0.1} required value={s.dailyLimitUsd} onChange={(e) => change({ dailyLimitUsd: +e.target.value })} /></Field>
        <Choice label="When employees propose a rule" value={s.approveRules ? "ask" : "auto"} onChange={(v) => change({ approveRules: v === "ask" })}
          options={[["ask", "Ask me first", "It waits in your inbox."], ["auto", "Use it right away", "The team learns faster, but a bad rule can spread before you see it."]]} />
        <Field label="How many colleagues answer a new forum post" hint="Each answer costs a little. With 0, nobody answers by themselves."><input type="number" min={0} max={5} value={s.forumReplies} onChange={(e) => change({ forumReplies: +e.target.value })} /></Field>
        <div className="row"><button className="btn main">Save</button>{saved && <span role="status">Saved</span>}</div>
      </form>
      {!practice && <><h3>Anthropic key</h3><p className="soft">It’s kept in a file on this computer and never shown here.</p><KeyForm /></>}
      <h3>Record a day</h3>
      <p className="soft">Records everything your team does, so other people can replay it on a web page without spending anything. The page would show your company’s description, rules and work.</p>
      <div className="row"><button className="btn" onClick={() => act({ type: "record", on: !recording })}>{recording ? "Stop recording" : recorded ? "Record a new day" : "Start recording"}</button>
        {recording ? <span>Recording now</span> : recorded && <span className="soft">You have a recording. Starting again replaces it.</span>}</div>
    </div>
  );
}

export function KeyForm({ onSaved }: { onSaved?: () => void }) {
  const [key, setKey] = useState("");
  const [state, setState] = useState("");
  return (
    <form className="row keyform" onSubmit={async (e) => {
      e.preventDefault();
      try { await call("key", { key }); setKey(""); setState("Saved"); onSaved?.(); } catch (x) { setState((x as Error).message); }
    }}>
      <input type="password" autoComplete="off" required aria-label="Anthropic key" placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} />
      <button className="btn">Save key</button>{state && <span role="status">{state}</span>}
    </form>
  );
}
