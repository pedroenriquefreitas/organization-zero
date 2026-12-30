// A team that isn't saved yet: for a new company, or a proposal for one that exists. Everything on it can be changed.
import { listed, tr } from "../../shared/language.ts";
import { useState } from "react";
import { bosses, leaders, moveUnder, planOf, reports, settle, slug, titleFrom, type Company, type Employee, type Group, type Job } from "../../shared/model.ts";
import { missing, toolName } from "../../shared/connections.ts";
import { equal, type TeamDraft } from "./apply.ts";
import { OrgChart } from "./chart.tsx";
import { EmployeeForm, JobForm, newEmployee, newJob, type About } from "./editors.tsx";
import { readsText } from "./connections.tsx";
import { NewManager, NobodyToManage, type Takes } from "./managers.tsx";
import { DAY_NAMES, Face, Icon, LEVELS } from "./parts.tsx";

const isPlan = (t: Group, j: Job) => leaders(t).includes(j.employee) && planOf(t, j.employee)?.id === j.id;
const jobsOf = (t: Group, id: string) => t.jobs.filter((j) => j.employee === id && !isPlan(t, j));

/** Takes someone out. Their people move up, and their jobs end. */
export function without<T extends TeamDraft>(d: T, id: string): T {
  const gone = d.employees.find((e) => e.id === id);
  return { ...d, employees: d.employees.filter((e) => e.id !== id).map((e) => (e.manager === id ? { ...e, manager: gone?.manager } : e)), jobs: d.jobs.filter((j) => j.employee !== id),
    rules: d.rules.map((r) => (r.appliesTo === "everyone" ? r : { ...r, appliesTo: r.appliesTo.filter((x) => x !== id) })).filter((r) => r.appliesTo.length),
    ...(d.coordinator === id || d.director === id ? { structure: "direct" as const, coordinator: undefined, director: undefined } : {}) };
}
/** Puts someone back the way they are today, with the jobs they have today. */
function asBefore(base: TeamDraft, d: TeamDraft, id: string): TeamDraft {
  const old = base.employees.find((e) => e.id === id)!;
  const theirs = base.jobs.filter((j) => j.employee === id);
  const lead = base.structure !== "direct" && [base.coordinator, base.director].includes(id) && !d.employees.some((e) => e.id === id);
  return { ...d, ...(lead ? { structure: base.structure, coordinator: base.coordinator, director: base.director } : {}),
    employees: d.employees.some((e) => e.id === id) ? d.employees.map((e) => (e.id === id ? old : e)) : [...d.employees, old],
    jobs: [...d.jobs.filter((j) => j.employee !== id && !theirs.some((x) => x.id === j.id)), ...theirs] };
}
/** What a proposal changes for one person, in plain words. */
function changesFor(base: TeamDraft, d: TeamDraft, e: Employee): string[] {
  const old = base.employees.find((x) => x.id === e.id);
  if (!old) return [];
  const name = (id: string) => (id === "you" ? "you" : d.employees.find((x) => x.id === id)?.name ?? id);
  const boss = bosses(d)[e.id];
  const now = jobsOf(d, e.id), was = jobsOf(base, e.id);
  return [
    ...(leaders(d).includes(e.id) !== leaders(base).includes(e.id) ? [leaders(d).includes(e.id) ? tr`Becomes a manager` : tr`Is not a manager any more`] : []),
    ...(boss !== bosses(base)[e.id] ? [tr`Reports to ${name(boss)}`] : []),
    ...(e.role !== old.role ? [tr`New role: ${e.role}`] : []), ...(e.instructions !== old.instructions ? [tr`New instructions`] : []),
    ...now.filter((j) => !was.some((x) => x.id === j.id)).map((j) => (base.jobs.some((x) => x.id === j.id) ? tr`Takes “${j.title}”` : tr`New job: ${j.title}`)),
    ...now.filter((j) => was.some((x) => x.id === j.id && !equal(x, j))).map((j) => tr`“${j.title}” changes`),
    ...was.filter((j) => !now.some((x) => x.id === j.id)).map((j) => { const to = d.jobs.find((x) => x.id === j.id); return to ? tr`“${j.title}” goes to ${name(to.employee)}` : tr`Stops doing “${j.title}”`; }),
  ];
}
export function Crew<T extends TeamDraft>({ d, base, about, tools: has, onChange }: { d: T; /** The team as it is today, when there is one. */ base?: TeamDraft; about: About; /** What is connected. */ tools?: Pick<Company, "database" | "connections">; onChange: (d: T) => void }) {
  const [edit, setEdit] = useState<{ employee?: Employee; job?: Job; was?: string }>({});
  const [next, setNext] = useState<{ after: T; who: string[] }>();
  const tools = has ?? { connections: [] };
  const waits = [...new Set(d.jobs.filter((j) => !base?.jobs.some((x) => equal(x, j))).flatMap((j) => missing(tools, j)))];
  const change = (x: Partial<TeamDraft>) => onChange({ ...d, ...x });
  const arrange = (after: T, takes?: Takes) => { onChange({ ...after, ...settle(d, after, takes) }); setNext(undefined); };
  const lead = leaders(d);
  const state = (e: Employee) => (!base ? "" : !base.employees.some((x) => x.id === e.id) ? "new" : changesFor(base, d, e).length ? "changed" : "same");
  const people = base ? d.employees.filter((e) => state(e) !== "same") : d.employees;
  const same = base ? d.employees.filter((e) => state(e) === "same") : [];
  const leaving = base?.employees.filter((e) => !d.employees.some((x) => x.id === e.id)) ?? [];
  const rules = base ? d.rules.filter((r) => !base.rules.some((x) => x.text === r.text)) : [];
  const routine = (j: Job) => (j.schedule?.on ? tr`. By itself at ${j.schedule.time}, ${j.schedule.days.length === 7 ? tr`every day` : listed(j.schedule.days.map((n) => DAY_NAMES[n]))}` : "");
  return (
    <>
      <OrgChart team={d} small marks={base && Object.fromEntries(d.employees.map((e) => [e.id, state(e)]))} onChoose={(id) => setEdit({ employee: d.employees.find((e) => e.id === id), was: id })}
        onMove={(id, boss) => { const after = moveUnder(d, id, boss); if (boss === "you" || lead.includes(boss)) arrange(after); else setNext({ after, who: [boss] }); }} />
      {d.employees.length > 1 && <p className="soft tip">{tr`Drag someone onto a colleague to change who they report to.`}</p>}
      {waits.length > 0 && <p className="where">{tr`Some jobs read ${listed(waits.map((id) => toolName(tools, id)))}, which you haven’t connected yet. You can say yes now. Those jobs wait, and the app then helps you connect each one.`}</p>}
      <div className="crew">
        {people.map((e) => (
          <section key={e.id}>
            <div className="person"><Face e={e} size={56} /><div><h2>{e.name}</h2><p className="soft">{e.role}{state(e) === "new" && <em className="mark">{tr`New`}</em>}</p></div><button className="link" onClick={() => setEdit({ employee: e, was: e.id })}>{tr`Edit`}</button></div>
            {base && state(e) === "changed" ? <ul className="diff">{changesFor(base, d, e).map((x) => <li key={x}>{x}</li>)}</ul> : <>
              <p className="bio">{e.instructions}</p>
              {lead.includes(e.id) && <p className="soft">{tr`Leads ${listed(reports(d, e.id).map((id) => d.employees.find((x) => x.id === id)!.name)) || tr`the team`}. Plans, gives out the work and checks it.`}</p>}</>}
            {(!base || state(e) === "new") && jobsOf(d, e.id).map((j) => <button key={j.id} className="job" onClick={() => setEdit({ job: j, was: j.id })}><span><b>{j.title}</b><small>{LEVELS[j.autonomy][0]}{readsText(tools, j) && `. ${readsText(tools, j)}`}{routine(j)}</small></span></button>)}
            {!base && !lead.includes(e.id) && <button className="link" onClick={() => setEdit({ job: newJob(e.id) })}>{tr`Add a job`}</button>}
            {base && (state(e) === "new" ? <button className="link" onClick={() => onChange(without(d, e.id))}>{tr`Leave ${e.name} out`}</button>
              : <button className="link" onClick={() => arrange({ ...d, ...asBefore(base, d, e.id) })}>{tr`Keep ${e.name} as today`}</button>)}
          </section>))}
        {base && leaving.map((e) => (
          <section key={e.id}>
            <div className="person"><Face e={e} size={56} /><div><h2>{e.name}</h2><p className="soft">{e.role}<em className="mark off">{tr`Leaves`}</em></p></div></div>
            <p className="bio">{tr`${e.name} and the jobs nobody takes over go away. Past work stays in the history.`}</p>
            <button className="link" onClick={() => arrange({ ...d, ...asBefore(base, d, e.id) })}>{tr`Keep ${e.name}`}</button>
          </section>))}
        {!base && d.employees.length < 20 && <button className="add" onClick={() => setEdit({ employee: newEmployee(d.employees.length) })}>{tr`Add an employee`}</button>}
      </div>
      {base && rules.length > 0 && <div className="newrules"><h3>{tr`New rules`}</h3><ul>{rules.map((r) => <li key={r.text}><span>{r.text} <small>{r.appliesTo === "everyone" ? tr`Everyone` : listed(r.appliesTo.map((id) => d.employees.find((e) => e.id === id)?.name ?? id))}</small></span>
        <button className="icon" title={tr`Leave this rule out`} aria-label={tr`Leave this rule out`} onClick={() => change({ rules: d.rules.filter((x) => x !== r) })}><Icon name="trash" /></button></li>)}</ul></div>}
      {same.length > 0 && <p className="soft">{tr`${listed(same.map((e) => e.name))} ${same.length > 1 ? tr`stay` : tr`stays`} exactly the same.`}</p>}

      {edit.employee && <EmployeeForm value={edit.employee} about={about} chart={d} onClose={() => setEdit({})} onRemove={edit.was && d.employees.length > 1 ? () => { onChange(without(d, edit.was!)); setEdit({}); } : undefined}
        onSave={(e, team, takes) => {
          const id = edit.was ?? slug(e.name, [...d.employees, ...(base?.employees ?? [])].map((x) => x.id));
          const employees = (edit.was ? d.employees.map((x) => (x.id === id ? { ...e, id } : x)) : [...d.employees, { ...e, id }])
            .map((x) => (x.id === id || (x.manager === id) === team.includes(x.id) ? x : { ...x, manager: team.includes(x.id) ? id : undefined }));
          arrange({ ...d, employees }, takes);
          setEdit({});
        }} />}
      {edit.job && <JobForm value={edit.job} tools={tools} employees={d.employees.filter((e) => !lead.includes(e.id))} onClose={() => setEdit({})} onRemove={edit.was ? () => { change({ jobs: d.jobs.filter((j) => j.id !== edit.was) }); setEdit({}); } : undefined}
        onSave={(j) => {
          const title = j.title.trim() || titleFrom(j.instructions);
          change({ jobs: edit.was ? d.jobs.map((x) => (x.id === edit.was ? { ...j, title, id: x.id } : x)) : [...d.jobs, { ...j, title, id: slug(title, ["forum", ...[...d.jobs, ...(base?.jobs ?? [])].map((x) => x.id)]) }] });
          setEdit({});
        }} />}
      {next && <NewManager before={d} after={next.after} who={next.who} onClose={() => setNext(undefined)} onConfirm={(takes) => arrange(next.after, takes)} />}
      <NobodyToManage key={String(!d.employees.length)} team={d} onEmployee={(id) => arrange({ ...d, employees: d.employees.map((e) => (e.id === id ? { ...e, leads: undefined } : e)) })} />
    </>
  );
}
