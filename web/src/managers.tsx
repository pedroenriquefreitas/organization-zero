// What happens when somebody becomes a manager, or stops being one.
import { useEffect, useRef, useState } from "react";
import { handOver, leaders, reports, type Group } from "../../shared/model.ts";
import { Dialog, Field } from "./parts.tsx";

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
  const names = new Intl.ListFormat("en").format(who.map(name));
  return (
    <Dialog title={who.length > 1 ? `Make ${names} managers?` : `Make ${names} a manager?`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); onConfirm(takes); }}>
        <p>Managers don’t have jobs of their own. They plan, give work to their people, check what comes back and bring you one result. Employees are the ones who have jobs.</p>
        {giving.map(({ id, jobs }) => free.length ? (
          <Field key={id} label={`Who takes ${name(id)}’s ${jobs.length > 1 ? `${jobs.length} jobs` : "job"}?`} hint={jobs.map((j) => j.title).join(", ")}>
            <select value={takes[id]} onChange={(e) => setTakes({ ...takes, [id]: e.target.value })}>{free.map((e) => <option key={e.id} value={e.id}>{e.name}, {e.role}</option>)}</select></Field>
        ) : <p key={id} className="soft">There’s no employee to take {name(id)}’s jobs yet. They wait with {name(id)} until you give them to someone.</p>)}
        {giving.length > 0 && <p className="soft">Everything {names} already did stays in the history.</p>}
        <div className="row"><button className="btn main">{who.length > 1 ? "Make them managers" : `Make ${names} a manager`}</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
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
    <Dialog title={`${e.name} has nobody to manage`} onClose={close}>
      <p>The last person on {e.name}’s team is gone. Do you want to make {e.name} an employee again? Then you can give {e.name} jobs.</p>
      <div className="row"><button className="btn main" onClick={() => { close(); onEmployee(e.id); }}>Make {e.name} an employee</button><button className="btn" onClick={close}>Keep as a manager</button></div>
    </Dialog>
  );
}
