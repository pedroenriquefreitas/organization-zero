// Forms to change an employee, a job or a rule. Also used while creating a company.
import { useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { below, bosses, COLORS, DAYS, leaders, reports, SHAPES, type Autonomy, type Company, type Employee, type Group, type Job, type Rule } from "../../shared/model.ts";
import { connected, toolName, toolsOf } from "../../shared/connections.ts";
import { NewManager, type Takes } from "./managers.tsx";
import { Choice, Dialog, Face, Field, Icon, LEVELS } from "./parts.tsx";
import { Write } from "./voice.tsx";

const submit = (go: () => void) => (e: FormEvent) => { e.preventDefault(); go(); };

export const newEmployee = (n: number): Employee => ({ id: "", name: "", role: "", instructions: "", color: COLORS[n % 6], shape: SHAPES[n % 6] });
export const newJob = (employee: string): Job => ({ id: "", title: "", employee, autonomy: "review", maxCostUsd: 0.5, instructions: "" });

/** The text about the company that every employee gets. */
export type About = { name: string; text: string; onSave: (text: string) => Promise<unknown> | void };
/** A button that opens the text about the company, to read and change it. */
export function AboutButton({ about, more, className = "link", children }: { about: About; /** What stands below the text. */ more?: ReactNode; className?: string; children: ReactNode }) {
  const [text, setText] = useState<string>();
  const close = () => setText(undefined);
  return (
    <>
      <button type="button" className={className} onClick={() => setText(about.text)}>{children}</button>
      {/* It can open on top of another form, so it stays outside of it. */}
      {text !== undefined && createPortal(<Dialog title={`About ${about.name}`} onClose={close} wide>
        <form onSubmit={async (e) => { e.preventDefault(); e.stopPropagation(); if ((await about.onSave(text)) !== undefined) close(); }}>
          <Field label="What every employee should know">
            <Write autoFocus required minLength={10} maxLength={20000} rows={16} value={text} onText={(text) => setText(text)}
              placeholder={"What the company does, and for whom.\nWhat you sell or offer, and how it works.\nWho your customers are, and what they care about.\nWhat makes you different.\nHow you talk, and words you never use.\nWhat you want to reach this year."} /></Field>
          <div className="row"><button className="btn main">Save</button><button type="button" className="btn" onClick={close}>Cancel</button><span className="soft">Used from the next job on</span></div>
        </form>
        {more}
      </Dialog>, document.body)}
    </>
  );
}

/** Where someone stands in the team: if they lead others, who they report to, and who reports to them. */
function PlaceInTeam({ e, chart, team, onChange, onTeam }: { e: Employee; chart: Group; team: string[]; onChange: (x: Partial<Employee>) => void; onTeam: (ids: string[]) => void }) {
  const name = e.name || "this employee";
  const called = (id: string) => chart.employees.find((x) => x.id === id)?.name ?? id;
  const all = bosses(chart);
  // The coordinator and the director have their place because of the structure.
  if (e.id && chart.structure !== "direct" && chart.structure !== "open" && (e.id === chart.coordinator || (chart.structure === "director" && e.id === chart.director))) {
    return <p className="soft">{name} leads the whole team. To choose someone else, change how the team works together.</p>;
  }
  const usual = chart.structure === "coordinator" || chart.structure === "director" ? chart.coordinator : undefined;
  const under = e.id ? below(chart, e.id) : [];
  const above: string[] = [];
  for (let up = e.manager ?? usual; up && up !== "you" && !above.includes(up); up = all[up]) above.push(up);
  const managers = chart.employees.filter((x) => x.leads && x.id !== e.id && x.id !== usual && !under.includes(x.id) && !team.includes(x.id));
  const possible = chart.employees.filter((x) => x.id !== e.id && x.id !== usual && !(chart.structure === "director" && x.id === chart.director) && !above.includes(x.id));
  return (
    <>
      <Choice label="Their place in the team" value={e.leads ? "manager" : "employee"} onChange={(v) => onChange({ leads: v === "manager" })}
        options={[["employee", "Employee", "Has jobs, and does the work."], ["manager", "Manager", "Has no jobs. Plans, gives work to their people, checks it and brings back one result."]]} />
      {(managers.length > 0 || e.manager) && <Field label="Who they report to"><select value={managers.some((x) => x.id === e.manager) ? e.manager : ""} onChange={(x) => onChange({ manager: x.target.value || undefined })}>
        <option value="">{usual ? `${called(usual)}, who coordinates` : chart.structure === "open" ? "Nobody. They talk with everyone" : "You"}</option>
        {managers.map((x) => <option key={x.id} value={x.id}>{x.name}, {x.role}</option>)}</select></Field>}
      {e.leads && possible.length > 0 && <fieldset><legend>Who reports to {name}</legend><div className="row">{possible.map((x) => (
        <button type="button" key={x.id} className="chip" aria-pressed={team.includes(x.id)} onClick={() => onTeam(team.includes(x.id) ? team.filter((i) => i !== x.id) : [...team, x.id])}>{x.name}</button>))}</div></fieldset>}
    </>
  );
}

export function EmployeeForm({ value, about, chart, onSave, onClose, onRemove }: { value: Employee; about: About; chart: Group; /** "team" is who reports to them, when they are a manager. */ onSave: (e: Employee, team: string[], takes?: Takes) => void; onClose: () => void; onRemove?: () => void }) {
  const [e, set] = useState(value);
  const [team, setTeam] = useState(value.id && value.leads ? reports(chart, value.id) : []);
  const [sure, setSure] = useState(false);
  const [asking, setAsking] = useState(false);
  const mine = e.leads ? team : [];
  const after: Group = { ...chart, employees: chart.employees.map((x) => (x.id === e.id ? e : mine.includes(x.id) ? { ...x, manager: e.id } : x.manager === e.id ? { ...x, manager: undefined } : x)) };
  const starts = !!e.id && !leaders(chart).includes(e.id) && leaders(after).includes(e.id);
  return (
    <Dialog title={value.id ? `Edit ${value.name}` : "New employee"} onClose={onClose}>
      {asking && <NewManager before={chart} after={after} who={[e.id]} onClose={() => setAsking(false)} onConfirm={(takes) => { setAsking(false); onSave(e, mine, takes); }} />}
      <form onSubmit={submit(() => (starts ? setAsking(true) : onSave(e, mine)))}>
        <div className="looks">
          <Face e={e} size={92} />
          <div>
            <div className="row" role="group" aria-label="Color">{COLORS.map((c) => <button type="button" key={c} className="swatch" style={{ background: `var(--${c})` }} aria-label={c} aria-pressed={e.color === c} onClick={() => set({ ...e, color: c })} />)}</div>
            <div className="row" role="group" aria-label="Shape">{SHAPES.map((s) => <button type="button" key={s} className="shape" aria-label={s} aria-pressed={e.shape === s} onClick={() => set({ ...e, shape: s })}><Face e={{ ...e, shape: s }} size={30} /></button>)}</div>
          </div>
        </div>
        <Field label="Name"><input required maxLength={60} value={e.name} onChange={(x) => set({ ...e, name: x.target.value })} /></Field>
        <Field label="Role"><input required maxLength={80} value={e.role} placeholder="Writer" onChange={(x) => set({ ...e, role: x.target.value })} /></Field>
        <PlaceInTeam e={e} chart={chart} team={team} onChange={(x) => set({ ...e, ...x })} onTeam={setTeam} />
        <label className="switch"><span><b>Can use the internet</b><small>{e.offline ? "Works only with what you and their colleagues give them." : "Never in a job that reads your private tools, so that data stays in."}</small></span>
          <input type="checkbox" role="switch" checked={!e.offline} onChange={(x) => set({ ...e, offline: !x.target.checked || undefined })} /></label>
        <label className="switch"><span><b>Makes visuals</b><small>{e.draws ? "Makes ads and posts you can download. Uses the AI of whoever leads the team." : "Switch it on for a designer."}</small></span>
          <input type="checkbox" role="switch" checked={!!e.draws} onChange={(x) => set({ ...e, draws: x.target.checked || undefined })} /></label>
        <div className="field"><div className="labels"><span id="only">Only about {e.name || "this employee"}</span><small>Already knows <AboutButton about={about}>about {about.name}</AboutButton></small></div>
          <Write rows={6} aria-labelledby="only" value={e.instructions} placeholder={"How they work and talk, and what only they need to know.\n\nFor example: You are careful and friendly. You explain things with everyday examples."} onText={(text) => set({ ...e, instructions: text })} /></div>
        <div className="row"><button className="btn main">Save</button>
          {onRemove && <button type="button" className="btn quiet" onClick={() => (sure ? onRemove() : setSure(true))}>{sure ? "Yes, remove them and their jobs" : "Remove employee"}</button>}</div>
      </form>
    </Dialog>
  );
}

/** A job is written the way you would ask a colleague. The employee works out the steps. */
export function JobForm({ value, employees, plans, tools, onSave, onClose, onRemove }: { value: Job; /** Who can have it. */ employees: Employee[]; /** How a manager plans, instead of a job. */ plans?: string; /** What is connected. */ tools?: Pick<Company, "database" | "connections">; onSave: (j: Job) => void; onClose: () => void; onRemove?: () => void }) {
  const [j, set] = useState(value);
  const [sure, setSure] = useState(false);
  const uses = toolsOf(j);
  const offered = plans ? [] : [...new Set([...(tools ? connected(tools) : []), ...toolsOf(value), ...uses])];
  const called = (id: string) => (id === "database" ? "Database" : toolName(tools ?? {}, id));
  const toggle = (id: string) => { const now = uses.includes(id) ? uses.filter((x) => x !== id) : [...uses, id]; const rest = now.filter((x) => x !== "database"); set({ ...j, data: now.includes("database") || undefined, uses: rest.length ? rest : undefined }); };
  const s = j.schedule ?? { on: false, days: [1, 2, 3, 4, 5], time: "09:00" };
  const routine = (x: Partial<typeof s>) => set({ ...j, schedule: { ...s, ...x } });
  const name = employees.find((e) => e.id === j.employee)?.name ?? plans ?? "your employee";
  return (
    <Dialog title={plans ? `How ${plans} plans` : value.id ? value.title : `New job for ${name}`} onClose={onClose} wide>
      <form onSubmit={submit(() => onSave(j))}>
        <div className="composer">
          <Write autoFocus required rows={8} value={j.instructions} aria-label={`What should ${name} do?`}
            placeholder={`What should ${name} do? Write it like you’d tell a colleague.\n\nFor example: Every morning, see what our three competitors posted yesterday and tell me if anything matters for us. Keep it under 150 words, with links.`}
            onText={(text) => set({ ...j, instructions: text })} />
          <div className="tools">
            <button type="button" className="chip" aria-pressed={s.on} disabled={!!j.ask} onClick={() => routine({ on: !s.on })}><Icon name="clock" /> Routine</button>
            {(j.toBlog || (tools?.connections.some((x) => x.kind === "blog") && !plans && !uses.length)) && <button type="button" className="chip" aria-pressed={!!j.toBlog} title="When the text is finished, the app saves it on your blog as a draft. Only you can see it until you publish it there." onClick={() => set({ ...j, toBlog: !j.toBlog || undefined })}><Icon name="save" /> Draft on my blog</button>}
            {offered.map((id) => <button type="button" key={id} className="chip" aria-pressed={uses.includes(id)} title={`Reads ${called(id)}`} onClick={() => toggle(id)}><Icon name="data" /> {called(id)}</button>)}
            <select className="chip" aria-label="When it’s ready" value={j.autonomy} onChange={(e) => set({ ...j, autonomy: e.target.value as Autonomy })}>
              {(Object.keys(LEVELS) as Autonomy[]).map((l) => <option key={l} value={l}>{LEVELS[l][0]}</option>)}</select>
            <small>{LEVELS[j.autonomy][1]}</small>
          </div>
        </div>
        {s.on && !j.ask && <fieldset className="routine"><legend>Start by itself on these days, while the app is open</legend><div className="row">
          {DAYS.map((d, n) => <button type="button" key={d} className="chip" aria-pressed={s.days.includes(n)} onClick={() => routine({ days: s.days.includes(n) ? s.days.filter((x) => x !== n) : [...s.days, n].sort() })}>{d}</button>)}
          <input type="time" required aria-label="Time" value={s.time} onChange={(e) => routine({ time: e.target.value })} />
        </div></fieldset>}
        {!plans && !uses.length && employees.find((e) => e.id === j.employee)?.offline ? <p className="soft">{name} can’t use the internet, so give them the facts they need. You can switch it on when you edit {name}.</p> : uses.length ? <p className="soft">{name} reads {new Intl.ListFormat("en").format(uses.map((id) => (id === "database" ? "your database" : called(id))))} for this job, and doesn’t open the web. Nothing there can be changed.</p> : <p className="soft">{name} plans first and decides how deep to go. You can also say it, like “go deep on this one” or “show me the outline before you go on”.</p>}
        <details className="more"><summary>More settings</summary><div>
          <div className="two">
            <Field label={plans ? "Name" : "Name of the job"}><input maxLength={120} value={j.title} placeholder="Chosen for you" onChange={(e) => set({ ...j, title: e.target.value })} /></Field>
            {!plans && <Field label="Who does it"><select value={j.employee} onChange={(e) => set({ ...j, employee: e.target.value })}>{employees.map((e) => <option key={e.id} value={e.id}>{e.name}, {e.role}</option>)}</select></Field>}
          </div>
          <Field label="Ask me for this each time">
            <input maxLength={300} disabled={s.on} placeholder={s.on ? "Not possible for a routine, because it starts alone" : "Paste the customer’s message"} value={j.ask ?? ""} onChange={(e) => set({ ...j, ask: e.target.value })} /></Field>
          <Field label="Stop when it costs about (US$)"><input type="number" min={0.05} max={100} step={0.05} required value={j.maxCostUsd} onChange={(e) => set({ ...j, maxCostUsd: +e.target.value })} /></Field>
        </div></details>
        <div className="row"><button className="btn main">{value.id ? "Save" : "Create job"}</button>
          {onRemove && <button type="button" className="btn quiet" onClick={() => (sure ? onRemove() : setSure(true))}><Icon name="trash" /> {sure ? "Yes, remove this job" : "Remove job"}</button>}</div>
      </form>
    </Dialog>
  );
}

export type RuleValue = Pick<Rule, "text" | "appliesTo">;
export function RuleFields({ value, employees, onChange, autoFocus }: { value: RuleValue; employees: Employee[]; onChange: (r: RuleValue) => void; autoFocus?: boolean }) {
  const some = value.appliesTo === "everyone" ? [] : value.appliesTo;
  return (
    <div className="rulefields">
      <Write required autoFocus={autoFocus} rows={2} maxLength={1000} aria-label="The rule" placeholder="Short and easy to check. One idea for each rule." value={value.text} onText={(text) => onChange({ ...value, text })} />
      <div className="row" role="group" aria-label="Who follows it">
        <button type="button" className="chip" aria-pressed={value.appliesTo === "everyone"} onClick={() => onChange({ ...value, appliesTo: "everyone" })}>Everyone</button>
        {employees.map((e) => <button type="button" key={e.id} className="chip" aria-pressed={some.includes(e.id)} onClick={() => {
          const next = some.includes(e.id) ? some.filter((x) => x !== e.id) : [...some, e.id];
          onChange({ ...value, appliesTo: next.length ? next : "everyone" });
        }}><Face e={e} size={20} /> {e.name}</button>)}
      </div>
    </div>
  );
}
/** Edits a rule in its own place in the list. */
export function RuleEditor({ rule, employees, onSave, onClose }: { rule?: Rule; employees: Employee[]; onSave: (r: RuleValue) => void; onClose: () => void }) {
  const [r, set] = useState<RuleValue>(rule ?? { text: "", appliesTo: "everyone" });
  return (
    <form onSubmit={submit(() => onSave(r))} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <RuleFields autoFocus value={r} employees={employees} onChange={set} />
      <div className="row"><button className="btn main">Save</button><button type="button" className="btn quiet" onClick={onClose}>Cancel</button></div>
    </form>
  );
}
