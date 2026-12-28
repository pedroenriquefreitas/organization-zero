// Forms to change an employee, a job or a rule. Also used while creating a company.
import { useState, type FormEvent } from "react";
import { COLORS, DAYS, SHAPES, type Autonomy, type Employee, type Job, type Rule, type Step } from "../../shared/model.ts";
import { Choice, Dialog, Face, Field, LEVELS } from "./parts.tsx";

const submit = (go: () => void) => (e: FormEvent) => { e.preventDefault(); go(); };

export const newEmployee = (n: number): Employee => ({ id: "", name: "", role: "", instructions: "", color: COLORS[n % 6], shape: SHAPES[n % 6] });
export const newJob = (employee: string): Job => ({ id: "", title: "", employee, autonomy: "review", maxCostUsd: 0.75, steps: [{ title: "" }] });

export function EmployeeForm({ value, onSave, onClose, onRemove }: { value: Employee; onSave: (e: Employee) => void; onClose: () => void; onRemove?: () => void }) {
  const [e, set] = useState(value);
  const [sure, setSure] = useState(false);
  return (
    <Dialog title={value.id ? `Edit ${value.name}` : "New employee"} onClose={onClose}>
      <form onSubmit={submit(() => onSave(e))}>
        <div className="looks">
          <Face e={e} size={92} />
          <div>
            <div className="row" role="group" aria-label="Color">{COLORS.map((c) => <button type="button" key={c} className="swatch" style={{ background: `var(--${c})` }} aria-label={c} aria-pressed={e.color === c} onClick={() => set({ ...e, color: c })} />)}</div>
            <div className="row" role="group" aria-label="Shape">{SHAPES.map((s) => <button type="button" key={s} className="shape" aria-label={s} aria-pressed={e.shape === s} onClick={() => set({ ...e, shape: s })}><Face e={{ ...e, shape: s }} size={30} /></button>)}</div>
          </div>
        </div>
        <Field label="Name"><input required maxLength={60} value={e.name} onChange={(x) => set({ ...e, name: x.target.value })} /></Field>
        <Field label="Role"><input required maxLength={80} value={e.role} placeholder="Writer" onChange={(x) => set({ ...e, role: x.target.value })} /></Field>
        <Field label="Who they are" hint="How they work and talk, and what they should know. Things they must always do are better as rules.">
          <textarea rows={6} value={e.instructions} placeholder="You are careful and friendly. You…" onChange={(x) => set({ ...e, instructions: x.target.value })} /></Field>
        <div className="row"><button className="btn main">Save</button>
          {onRemove && <button type="button" className="btn quiet" onClick={() => (sure ? onRemove() : setSure(true))}>{sure ? "Yes, remove them and their jobs" : "Remove employee"}</button>}</div>
      </form>
    </Dialog>
  );
}

export function JobForm({ value, employees, onSave, onClose, onRemove }: { value: Job; employees: Employee[]; onSave: (j: Job) => void; onClose: () => void; onRemove?: () => void }) {
  const [j, set] = useState(value);
  const [sure, setSure] = useState(false);
  const step = (i: number, s: Step) => set({ ...j, steps: j.steps.map((x, n) => (n === i ? s : x)) });
  const move = (i: number, d: number) => { const steps = [...j.steps]; [steps[i], steps[i + d]] = [steps[i + d], steps[i]]; set({ ...j, steps }); };
  const levels = Object.keys(LEVELS) as Autonomy[];
  const s = j.schedule ?? { on: false, days: [1, 2, 3, 4, 5], time: "09:00" };
  return (
    <Dialog title={value.id ? "Edit job" : "New job"} onClose={onClose} wide>
      <form onSubmit={submit(() => onSave(j))}>
        <div className="two">
          <Field label="Job"><input required maxLength={120} value={j.title} placeholder="Write a search article" onChange={(e) => set({ ...j, title: e.target.value })} /></Field>
          <Field label="Who does it"><select value={j.employee} onChange={(e) => set({ ...j, employee: e.target.value })}>{employees.map((e) => <option key={e.id} value={e.id}>{e.name}, {e.role}</option>)}</select></Field>
        </div>
        <div className="level">
          <label htmlFor="level">How much of it is yours</label>
          <output>{LEVELS[j.autonomy][0]}</output>
          <input id="level" type="range" min={0} max={3} value={levels.indexOf(j.autonomy)} aria-valuetext={LEVELS[j.autonomy][0]} onChange={(e) => set({ ...j, autonomy: levels[+e.target.value] })} />
          <small>{LEVELS[j.autonomy][1]}</small>
        </div>
        <fieldset className="steps"><legend>Steps</legend>
          {j.steps.map((x, i) => (
            <div key={i} className="step">
              <b>{i + 1}</b>
              <div>
                <textarea required rows={2} value={x.title} aria-label={`Step ${i + 1}`} placeholder={x.do === "fetch" ? "Open our price list" : "Search for what people ask about lamps"} onChange={(e) => step(i, { ...x, title: e.target.value })} />
                {x.do === "fetch" && <input required type="url" value={x.url ?? ""} aria-label="Web address" placeholder="https://" onChange={(e) => step(i, { ...x, url: e.target.value })} />}
                <div className="row">
                  <select aria-label="Who does this step" value={x.do ?? "agent"} onChange={(e) => step(i, { title: x.title, ...(e.target.value === "agent" ? {} : { do: e.target.value as "fetch" | "save" }) })}>
                    <option value="agent">The agent decides how</option>
                    <option value="fetch">Always the same: open a web page</option>
                    <option value="save">Always the same: save the work as a file</option>
                  </select>
                  {!x.do && j.autonomy !== "human" && j.steps.slice(i + 1).some((y) => !y.do) && <label className="tick"><input type="checkbox" checked={!!x.stop} onChange={(e) => step(i, { title: x.title, ...(e.target.checked ? { stop: true } : {}) })} />Show me before going on</label>}
                </div>
              </div>
              <div className="stepmoves">
                <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move step ${i + 1} up`}>↑</button>
                <button type="button" disabled={i === j.steps.length - 1} onClick={() => move(i, 1)} aria-label={`Move step ${i + 1} down`}>↓</button>
                <button type="button" disabled={j.steps.length === 1} onClick={() => set({ ...j, steps: j.steps.filter((_, n) => n !== i) })} aria-label={`Remove step ${i + 1}`}>×</button>
              </div>
            </div>
          ))}
          <button type="button" className="btn" onClick={() => set({ ...j, steps: [...j.steps, { title: "" }] })}>Add a step</button>
        </fieldset>
        <Field label="What do you need to give it each time?" hint="For example, “Paste the customer’s message”. Leave empty if it can start alone.">
          <input maxLength={300} value={j.ask ?? ""} onChange={(e) => set({ ...j, ask: e.target.value })} /></Field>
        {!j.ask && <fieldset className="routine"><legend>Routine</legend>
          <label className="tick"><input type="checkbox" checked={s.on} onChange={(e) => set({ ...j, schedule: { ...s, on: e.target.checked } })} />Start by itself on these days, while the app is open</label>
          {s.on && <div className="row">
            {DAYS.map((d, n) => <button type="button" key={d} className="day" aria-pressed={s.days.includes(n)} onClick={() => set({ ...j, schedule: { ...s, days: s.days.includes(n) ? s.days.filter((x) => x !== n) : [...s.days, n].sort() } })}>{d}</button>)}
            <input type="time" required aria-label="Time" value={s.time} onChange={(e) => set({ ...j, schedule: { ...s, time: e.target.value } })} />
          </div>}
        </fieldset>}
        <Field label="Stop when it costs about (US$)"><input type="number" min={0.05} max={100} step={0.05} required value={j.maxCostUsd} onChange={(e) => set({ ...j, maxCostUsd: +e.target.value })} /></Field>
        <div className="row"><button className="btn main">Save</button>
          {onRemove && <button type="button" className="btn quiet" onClick={() => (sure ? onRemove() : setSure(true))}>{sure ? "Yes, remove this job" : "Remove job"}</button>}</div>
      </form>
    </Dialog>
  );
}

export type RuleValue = Pick<Rule, "text" | "appliesTo">;
export function RuleFields({ value, employees, onChange }: { value: RuleValue; employees: Employee[]; onChange: (r: RuleValue) => void }) {
  const some = value.appliesTo === "everyone" ? [] : value.appliesTo;
  return (
    <>
      <Field label="The rule" hint="Short and easy to check. One idea for each rule."><textarea required rows={3} maxLength={1000} value={value.text} onChange={(e) => onChange({ ...value, text: e.target.value })} /></Field>
      <fieldset className="who"><legend>Who follows it</legend><div className="row">
        <button type="button" className="btn" aria-pressed={value.appliesTo === "everyone"} onClick={() => onChange({ ...value, appliesTo: "everyone" })}>Everyone</button>
        {employees.map((e) => <button type="button" key={e.id} className="btn" aria-pressed={some.includes(e.id)} onClick={() => {
          const next = some.includes(e.id) ? some.filter((x) => x !== e.id) : [...some, e.id];
          onChange({ ...value, appliesTo: next.length ? next : "everyone" });
        }}>{e.name}</button>)}
      </div></fieldset>
    </>
  );
}
export function RuleForm({ rule, employees, onSave, onClose, extra }: { rule?: Rule; employees: Employee[]; onSave: (r: RuleValue) => void; onClose: () => void; extra?: React.ReactNode }) {
  const [r, set] = useState<RuleValue>(rule ?? { text: "", appliesTo: "everyone" });
  return (
    <Dialog title={rule ? `Rule ${rule.number}` : "New rule"} onClose={onClose}>
      <form onSubmit={submit(() => onSave(r))}><RuleFields value={r} employees={employees} onChange={set} /><div className="row"><button className="btn main">Save</button>{extra}</div></form>
    </Dialog>
  );
}
export { Choice };
