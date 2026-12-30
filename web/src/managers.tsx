// What happens when somebody becomes a manager, or stops being one.
import { listed, tr } from "../../shared/language.ts";
import { useEffect, useRef, useState } from "react";
import { atWork, handOver, leaders, reports, type Company, type Group } from "../../shared/model.ts";
import { Dialog, Face, Field, nameOf } from "./parts.tsx";

/** Who takes the jobs of each new manager. */
export type Takes = Record<string, string>;

/** Explains what being a manager means, and asks who takes the jobs they have now. */
export function NewManager({ before, after, who, onConfirm, onClose }: {
  before: Group; after: Group; /** The people who start to lead. */ who: string[]; onConfirm: (takes: Takes) => void; onClose: () => void;
}) {
  const name = (id: string) => after.employees.find((e) => e.id === id)?.name ?? id;
  const lead = leaders(after);
  const free = after.employees.filter((e) => !lead.includes(e.id));
  const giving = handOver(before, after);
  const [takes, setTakes] = useState<Takes>(() => Object.fromEntries(giving.map(({ id }) => [id, reports(after, id).find((x) => !lead.includes(x)) ?? free[0]?.id ?? ""])));
  const names = listed(who.map(name));
  return (
    <Dialog title={who.length > 1 ? tr`Make ${names} managers?` : tr`Make ${names} a manager?`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); onConfirm(takes); }}>
        <p>{tr`Managers don’t have jobs of their own. They plan, give work to their people, check what comes back and bring you one result. Employees are the ones who have jobs.`}</p>
        {giving.map(({ id, jobs }) => free.length ? (
          <Field key={id} label={jobs.length > 1 ? tr`Who takes ${name(id)}’s ${jobs.length} jobs?` : tr`Who takes ${name(id)}’s job?`} hint={jobs.map((j) => j.title).join(", ")}>
            <select value={takes[id]} onChange={(e) => setTakes({ ...takes, [id]: e.target.value })}>{free.map((e) => <option key={e.id} value={e.id}>{e.name}, {e.role}</option>)}</select></Field>
        ) : <p key={id} className="soft">{tr`There’s no employee to take ${name(id)}’s jobs yet. They wait with ${name(id)} until you give them to someone.`}</p>)}
        {giving.length > 0 && <p className="soft">{tr`Everything ${names} already did stays in the history.`}</p>}
        <div className="row"><button className="btn main">{who.length > 1 ? tr`Make them managers` : tr`Make ${names} a manager`}</button><button type="button" className="btn" onClick={onClose}>{tr`Cancel`}</button></div>
      </form>
    </Dialog>
  );
}

/** When the last person leaves a manager's team, offers to make the manager an employee again. */
export function NobodyToManage({ team, onEmployee }: { team: Group; onEmployee: (id: string) => void }) {
  const before = useRef(team);
  const [id, setId] = useState<string>();
  useEffect(() => {
    const old = before.current;
    before.current = team;
    const alone = team.employees.find((e) => e.leads && !reports(team, e.id).length && old.employees.some((x) => x.id === e.id && x.leads) && reports(old, e.id).length);
    if (alone) setId(alone.id);
  }, [team]);
  const e = team.employees.find((x) => x.id === id);
  if (!e) return null;
  const close = () => setId(undefined);
  return (
    <Dialog title={tr`${e.name} has nobody to manage`} onClose={close}>
      <p>{tr`The last person on ${e.name}’s team is gone. Do you want to make ${e.name} an employee again? Then you can give ${e.name} jobs.`}</p>
      <div className="row"><button className="btn main" onClick={() => { close(); onEmployee(e.id); }}>{tr`Make ${e.name} an employee`}</button><button className="btn" onClick={close}>{tr`Keep as a manager`}</button></div>
    </Dialog>
  );
}

/** Before a change that would stop somebody's work: who that is, and what stops. */
export function StopFirst({ c, now, stops, onAnswer }: { c: Company; now: Date; stops: string[]; onAnswer: (yes: boolean) => void }) {
  // What gets finished while the person reads this goes off the list.
  const runs = c.runs.filter((r) => stops.includes(r.id) && ["next", "working", "waiting"].includes(r.status));
  const plan = c.plans.find((p) => stops.includes(p.id) && p.status === "working");
  const people = [...new Set([...(plan ? [plan.by] : []), ...runs.map(atWork)])];
  const minutes = (iso: string) => Math.max(1, Math.round((+now - +new Date(iso)) / 60_000));
  const names = listed(people.map((id) => nameOf(c, id)));
  const row = (key: string, id: string, title: string, text: string) => <li key={key}><Face e={c.employees.find((e) => e.id === id)} size={32} /><span><b>{title}</b><small>{nameOf(c, id)}, {text}</small></span></li>;
  return (
    <Dialog title={!people.length ? tr`Everyone is done now` : tr`Stop the work of ${people.length > 3 ? tr`${people.length} people` : names}?`} onClose={() => onAnswer(false)}>
      {people.length ? <>
        <p>{tr`This change to the team touches work that isn’t finished. If you go on, this stops:`}</p>
        <ul className="stops">{plan && row(plan.id, plan.by, plan.yes ? tr`Telling everyone what you said` : tr`Writing the plan`, tr`working now`)}{runs.map((r) => row(r.id, atWork(r), r.title, r.status === "working" ? tr`working for ${minutes(r.startedAt ?? r.createdAt)} min` : r.status === "next" ? tr`waiting in line` : tr`waiting for you`))}</ul>
        <p className="soft">{tr`What it cost so far is spent. The steps they took stay on the board.`}</p>
      </> : <p>{tr`The work finished while you were reading this, so nothing stops anymore.`}</p>}
      <div className="row"><button className="btn main" onClick={() => onAnswer(true)}>{people.length ? tr`Stop it and change the team` : tr`Change the team`}</button><button className="btn" onClick={() => onAnswer(false)}>{people.length ? tr`Let them finish` : tr`Cancel`}</button></div>
    </Dialog>
  );
}
