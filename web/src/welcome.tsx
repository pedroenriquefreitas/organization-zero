// The first steps: from an empty page to a team that is ready to work.
import { useRef, useState } from "react";
import { COLORS, handOver, leaders, moveUnder, planOf, reports, settle, SHAPES, slug, titleFrom, type Draft, type Employee, type Group, type Job } from "../../shared/model.ts";
import { call, stream, type Home } from "./api.ts";
import { OrgChart } from "./chart.tsx";
import { NewManager, NobodyToManage, type Takes } from "./managers.tsx";
import { EmployeeForm, JobForm, newEmployee, newJob, RuleFields } from "./editors.tsx";
import { Choice, Face, Field, Icon, LEVELS } from "./parts.tsx";
import { Write } from "./voice.tsx";
import { Proposing, type SoFar } from "./proposing.tsx";
import { KeyForm, StructurePicker } from "./views.tsx";

type Kit = Pick<Draft, "employees" | "jobs" | "rules" | "structure" | "coordinator">;
type Person = [name: string, role: string, about: string, jobs: [title: string, autonomy: Job["autonomy"], instructions: string, ask?: string][]];

const PLAN: Person[3][number] = ["Plan the day", "auto", "Decide what matters most today, using what you know about the company and what is already done. Give work to the right colleagues and write what you decided, in a few lines."];
const RESEARCH: Person = ["Leo", "Researcher", "You are Leo, the researcher. You are curious and exact. You always say where a fact came from, and you say so when you can't find something.", [
  ["Research a topic", "auto", "Search for good and recent sources. Compare what they say. Write a one-page summary with links to the sources.", "What should Leo research?"],
  ["Watch the competition", "auto", "Find what similar companies did or announced in the last two weeks. Write the three things that matter most for us, with links."]]];
function kit(people: Person[], rules: string[]): Kit {
  const employees = people.map(([name, role, instructions], i): Employee => ({ id: slug(name), name, role, instructions, color: COLORS[(i + 4) % 6], shape: SHAPES[(i + 4) % 6] }));
  const jobs = people.flatMap(([name, , , list]) => list.map(([title, autonomy, instructions, ask]): Job => ({
    id: slug(title), title, employee: slug(name), autonomy, maxCostUsd: 0.5, instructions, ...(ask ? { ask } : {}) })));
  return { employees, jobs, rules: rules.map((text) => ({ text, appliesTo: "everyone" })), structure: "coordinator", coordinator: employees[0].id };
}
const KITS: [string, string, () => Kit][] = [
  ["Content team", "Finds ideas and writes posts and articles", () => kit([
    ["Rosa", "Coordinator", "You are Rosa, the coordinator. You are organized and brief. You don't do the work yourself, you give it to the right colleague with everything they need.", [PLAN]], RESEARCH,
    ["Mia", "Writer", "You are Mia, the writer. You write short, warm and clear texts, without clichés.", [
      ["Write a post", "review", "Pick one idea that helps our customers today. Write the post in at most 100 words."],
      ["Write an article", "review", "Search for what people ask about our subject. Pick the best topic and say which ones you dropped. Write the article in 500 to 700 words."]]],
  ], ["Say where every number came from.", "Never promise something the company didn't say it does."])],
  ["Customer support", "Prepares answers and spots repeated problems", () => kit([
    ["Rosa", "Coordinator", "You are Rosa, the coordinator. You keep the team calm and make sure no customer is forgotten.", [PLAN]],
    ["Theo", "Support", "You are Theo, from support. You are patient. You answer the question first, then say what the customer can do next.", [
      ["Answer a customer", "review", "Understand what the customer really needs. Write a kind answer in at most 100 words.", "Paste the customer's message"],
      ["Prepare a difficult call", "prepare", "Summarize the problem. List the options, with the good and bad side of each. Suggest how to start the conversation.", "What happened with this customer?"]]],
    ["Ana", "Quality", "You are Ana, from quality. You look for the cause behind a complaint.", [
      ["Find the pattern in complaints", "auto", "Group the messages by cause. Write the three most common causes and one idea to fix each.", "Paste the messages"]]],
  ], ["Never promise a refund, a discount or a date. Ask the person first.", "If the company's information doesn't answer the question, ask the person. Never guess."])],
  ["Start from zero", "One employee, and you build the rest", () => ({ ...kit([["Sam", "Assistant", "You are Sam, a helpful assistant. You are clear and brief.", [["Help with a task", "review", "Understand the task. Do it, and say what you weren't sure about.", "What do you need?"]]]], []), structure: "direct", coordinator: undefined })],
];

const STEPS = ["Company", "Team", "Structure", "Rules"];
const languages = ["English", "Brazilian Portuguese", "Spanish", "French", "German", "Italian"];
const guess = () => ({ pt: "Brazilian Portuguese", es: "Spanish", fr: "French", de: "German", it: "Italian" })[navigator.language.slice(0, 2)] ?? "English";

export function Welcome({ home, onOpen, onKey }: { home: Home; onOpen: (id: string) => void; onKey: () => void }) {
  const [step, setStep] = useState(-1);
  const [d, set] = useState<Draft>({ name: "", about: "", language: guess(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, dailyLimitUsd: 3, approveRules: true, structure: "direct", employees: [], jobs: [], rules: [] });
  const [edit, setEdit] = useState<{ employee?: Employee; job?: Job; was?: string }>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const change = (x: Partial<Draft>) => set((old) => ({ ...old, ...x }));
  const go = (n: number) => { setError(""); setStep(n); window.scrollTo(0, 0); };
  const [proposing, setProposing] = useState<{ soFar: SoFar; changing?: string }>();
  const [wish, setWish] = useState("");
  const asking = useRef<AbortController>(null);
  const suggest = async (changing?: string) => {
    const stop = asking.current = new AbortController();
    setError("");
    setProposing({ changing, soFar: { employees: [], jobs: [], rules: [] } });
    window.scrollTo(0, 0);
    try {
      const { name, about, language, employees, jobs, rules } = d;
      for await (const x of stream("suggest", { name, about, language, ...(changing ? { change: changing, team: { employees, jobs, rules } } : {}) }, stop.signal)) {
        if (x.error) throw new Error(x.error);
        if (x.soFar) setProposing({ changing, soFar: x.soFar });
        if (x.team) { change(x.team); setWish(""); }
      }
    } catch (e) { if (!stop.signal.aborted) setError((e as Error).message); }
    setProposing(undefined);
  };
  const attempt = async (what: () => Promise<void>) => { setBusy(true); setError(""); try { await what(); } catch (e) { setError((e as Error).message); } setBusy(false); };

  const [next, setNext] = useState<{ after: Group; who: string[] }>();
  if (step < 0) return (
    <main className="hello">
      <Crowd />
      <h1>Run your own company of AI agents</h1>
      <p>You choose who works there, what they do and which rules they follow. They do the work, and you see everything.</p>
      <div className="row"><button className="btn main big" onClick={() => go(0)}>Create my company</button>
        {home.companies.map((x) => <button key={x.id} className="btn big" onClick={() => onOpen(x.id)}>{x.id === "stoccer" ? `Look around ${x.name}` : `Open ${x.name}`}</button>)}</div>
    </main>
  );

  /** Changes who leads whom. A new manager with jobs first needs someone to take them. */
  const arrange = (after: Group, takes?: Takes) => { change(settle(d, after, takes)); setNext(undefined); };
  const propose = (after: Group) => { const was = leaders(d); const who = leaders(after).filter((id) => !was.includes(id)); if (who.length && (handOver(d, after).length || after.structure === d.structure)) setNext({ after, who }); else arrange(after); };
  const plans = (j: Job) => leaders(d).includes(j.employee) && planOf(d, j.employee)?.id === j.id;
  const removeEmployee = (id: string) => {
    const gone = d.employees.find((e) => e.id === id);
    const employees = d.employees.filter((e) => e.id !== id).map((e) => (e.manager === id ? { ...e, manager: gone?.manager } : e));
    change({ employees, jobs: d.jobs.filter((j) => j.employee !== id), rules: d.rules.map((r) => (r.appliesTo === "everyone" ? r : { ...r, appliesTo: r.appliesTo.filter((x) => x !== id) })).map((r) => (r.appliesTo.length ? r : { ...r, appliesTo: "everyone" as const })),
      ...(d.coordinator === id || d.director === id ? { structure: "direct" as const, coordinator: undefined, director: undefined } : {}) });
  };
  return (
    <main className="setup">
      <ol className="progress" aria-label="Steps">{STEPS.map((s, i) => <li key={s} aria-current={i === step ? "step" : undefined} className={i <= step ? "on" : ""}><button disabled={i >= step} onClick={() => go(i)}>{s}</button></li>)}</ol>
      {error && <p className="banner" role="alert">{error}</p>}

      {step === 0 && <form onSubmit={(e) => { e.preventDefault(); go(1); }}>
        <h1>What’s your company?</h1>
        <Field label="Name"><input autoFocus required maxLength={80} value={d.name} onChange={(e) => change({ name: e.target.value })} /></Field>
        <Field label="What does it do, and what do you need help with?" hint="Write it like you’d tell a new colleague. Every employee will read this.">
          <Write required minLength={10} rows={6} value={d.about} placeholder="We sell handmade lamps online to people in small apartments. I need help writing articles and answering customers." onText={(text) => change({ about: text })} /></Field>
        <Field label="Language the team writes in"><select value={d.language} onChange={(e) => change({ language: e.target.value })}>{languages.map((l) => <option key={l}>{l}</option>)}</select></Field>
        <div className="row"><button className="btn main big">Next</button><button type="button" className="btn big" onClick={() => go(-1)}>Back</button></div>
      </form>}

      {step === 1 && proposing && <Proposing company={d.name} about={d.about} {...proposing} onCancel={() => asking.current?.abort()} />}

      {step === 1 && !proposing && !d.employees.length && <>
        <h1>Who works at {d.name}?</h1>
        <div className="kits">
          <button className="kit ai" disabled={busy || !home.connected} onClick={() => suggest()}>
            <span className="faces">{[0, 1, 2].map((i) => <Face key={i} e={{ color: COLORS[i + 1], shape: SHAPES[i + 1] }} size={44} />)}</span>
            <b>Suggest a team for me</b><small>Claude reads what you wrote and proposes people, jobs and rules. Costs a few cents.</small></button>
          {KITS.map(([name, hint, make]) => { const k = make(); return (
            <button key={name} className="kit" disabled={busy} onClick={() => change(k)}><span className="faces">{k.employees.map((e) => <Face key={e.id} e={e} size={44} />)}</span><b>{name}</b><small>{hint}</small></button>); })}
        </div>
        {!home.connected && <div className="keybox"><h3>To get a suggestion, connect Claude</h3><p className="soft">Create a key in the <a href="https://platform.claude.com" target="_blank" rel="noreferrer">Claude Console</a> and paste it here. It stays on this computer. You can also pick a ready-made team and do this later.</p><KeyForm onSaved={onKey} /></div>}
        <button className="btn big" onClick={() => go(0)}>Back</button>
      </>}
      {step === 1 && !proposing && d.employees.length > 0 && <>
        <h1>Meet your team</h1>
        <p className="lead">Change anything you like. You can also do it later.</p>
        <div className="crew">{d.employees.map((e) => (
          <section key={e.id}>
            <div className="person"><Face e={e} size={56} /><div><h2>{e.name}</h2><p className="soft">{e.role}</p></div><button className="link" onClick={() => setEdit({ employee: e, was: e.id })}>Edit</button></div>
            <p className="bio">{e.instructions}</p>
            {leaders(d).includes(e.id) && <p className="soft">Leads {new Intl.ListFormat("en").format(reports(d, e.id).map((id) => d.employees.find((x) => x.id === id)!.name)) || "the team"}. Plans, gives out the work and checks it.</p>}
            {d.jobs.filter((j) => j.employee === e.id && !plans(j)).map((j) => <button key={j.id} className="job" onClick={() => setEdit({ job: j, was: j.id })}><span><b>{j.title}</b><small>{LEVELS[j.autonomy][0]}</small></span></button>)}
            {!leaders(d).includes(e.id) && <button className="link" onClick={() => setEdit({ job: newJob(e.id) })}>Add a job</button>}
          </section>))}
          {d.employees.length < 12 && <button className="add" onClick={() => setEdit({ employee: newEmployee(d.employees.length) })}>Add an employee</button>}
        </div>
        {home.connected && <form className="wish" onSubmit={(e) => { e.preventDefault(); suggest(wish.trim()); }}>
          <Write single required aria-label="What should be different?" placeholder="Want something different? For example, add someone for Instagram" maxLength={1000} value={wish} onText={setWish} />
          <button className="btn">Change the team</button></form>}
        <div className="row"><button className="btn main big" onClick={() => go(2)}>Next</button><button className="btn big" onClick={() => change({ employees: [], jobs: [], rules: [], structure: "direct", coordinator: undefined, director: undefined })}>Choose another team</button></div>
      </>}

      {step === 2 && <>
        <h1>How do they work together?</h1>
        <p className="lead">The app follows this chart. Employees only give work to the people they’re connected to.</p>
        <StructurePicker employees={d.employees} value={d} onChange={(t) => propose({ ...d, ...t })} onMove={(id, boss) => propose(moveUnder(d, id, boss))} />
        {d.employees.length > 1 && <p className="soft">Drag someone onto a colleague to change who they report to.</p>}
        <div className="row"><button className="btn main big" onClick={() => go(3)}>Next</button><button className="btn big" onClick={() => go(1)}>Back</button></div>
      </>}

      {step === 3 && <form onSubmit={(e) => { e.preventDefault(); attempt(async () => onOpen((await call("companies", { ...d, rules: d.rules.filter((r) => r.text.trim()) })).id)); }}>
        <h1>What must they never forget?</h1>
        <p className="lead">Rules are numbered. When you ask why an employee did something, it points to the rule behind it.</p>
        <ol className="rules edit">{d.rules.map((r, i) => (
          <li key={i}><b>{i + 1}</b><div><RuleFields value={r} employees={d.employees} onChange={(v) => change({ rules: d.rules.map((x, n) => (n === i ? v : x)) })} /></div>
            <button type="button" className="icon" title="Delete this rule" aria-label={`Delete rule ${i + 1}`} onClick={() => change({ rules: d.rules.filter((_, n) => n !== i) })}><Icon name="trash" /></button></li>))}</ol>
        <button type="button" className="btn" onClick={() => change({ rules: [...d.rules, { text: "", appliesTo: "everyone" }] })}>Add a rule</button>
        <Choice label="When an employee learns something that could be a rule" value={d.approveRules ? "ask" : "auto"} onChange={(v) => change({ approveRules: v === "ask" })} options={[["ask", "I decide", "You turn their message into a rule with one click. Recommended."], ["auto", "Use it right away", "Faster, but a bad rule can spread before you see it."]]} />
        <Field label="Most to spend in a day (US$)" hint="No work starts if it could pass this limit."><input type="number" min={0.1} max={100} step={0.1} required value={d.dailyLimitUsd} onChange={(e) => change({ dailyLimitUsd: +e.target.value })} /></Field>
        <div className="row"><button className="btn main big" disabled={busy}>Open {d.name}</button><button type="button" className="btn big" onClick={() => go(2)}>Back</button></div>
      </form>}

      {edit.employee && <EmployeeForm value={edit.employee} about={{ name: d.name, text: d.about, onSave: (about) => { change({ about }); return Promise.resolve(true); } }} chart={d} onClose={() => setEdit({})} onRemove={edit.was && d.employees.length > 1 ? () => { removeEmployee(edit.was!); setEdit({}); } : undefined}
        onSave={(e, team, takes) => {
          const id = edit.was ?? slug(e.name, d.employees.map((x) => x.id));
          const employees = (edit.was ? d.employees.map((x) => (x.id === id ? { ...e, id } : x)) : [...d.employees, { ...e, id }])
            .map((x) => (x.id === id || (x.manager === id) === team.includes(x.id) ? x : { ...x, manager: team.includes(x.id) ? id : undefined }));
          arrange({ ...d, employees }, takes);
          setEdit({});
        }} />}
      {next && <NewManager before={d} after={next.after} who={next.who} onClose={() => setNext(undefined)} onConfirm={(takes) => arrange(next.after, takes)} />}
      <NobodyToManage key={String(!d.employees.length)} team={d} onEmployee={(id) => arrange({ ...d, employees: d.employees.map((e) => (e.id === id ? { ...e, leads: undefined } : e)) })} />
      {edit.job && <JobForm value={edit.job} employees={d.employees.filter((e) => !leaders(d).includes(e.id))} onClose={() => setEdit({})} onRemove={edit.was ? () => { change({ jobs: d.jobs.filter((j) => j.id !== edit.was) }); setEdit({}); } : undefined}
        onSave={(j) => { change({ jobs: edit.was ? d.jobs.map((x) => (x.id === edit.was ? { ...j, title: j.title.trim() || titleFrom(j.instructions), id: x.id } : x)) : [...d.jobs, { ...j, title: j.title.trim() || titleFrom(j.instructions), id: slug(j.title.trim() || titleFrom(j.instructions), ["forum", ...d.jobs.map((x) => x.id)]) }] }); setEdit({}); }} />}
    </main>
  );
}

const Crowd = () => (
  <OrgChart small team={{ structure: "coordinator", coordinator: "a", employees: ["Rosa", "Leo", "Mia", "Theo"].map((name, i) => ({ id: "abcd"[i], name, role: ["Coordinator", "Researcher", "Writer", "Support"][i], color: COLORS[[4, 5, 0, 1][i]], shape: SHAPES[[4, 5, 0, 1][i]], instructions: "" })) }}
    moving={[["you", "a"], ["a", "b"], ["d", "a"]]} />
);
