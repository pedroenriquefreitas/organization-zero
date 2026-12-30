// The first steps: from an empty page to a team that is ready to work.
import { closest, inEnglish, language, tr } from "../../shared/language.ts";
import { useState } from "react";
import { COLORS, coordinatorOf, handOver, moveUnder, settle, SHAPES, slug, type Draft, type Employee, type Group, type Job } from "../../shared/model.ts";
import { EXAMPLE } from "../../shared/departments.ts";
import { call, type Home } from "./api.ts";
import { AiChoice, ConnectAi, isConnected, startingAi } from "./ai.tsx";
import { OrgChart } from "./chart.tsx";
import { LanguageSelect, nameHere, WRITTEN } from "./languages.tsx";
import { Crew } from "./draft.tsx";
import { RuleFields } from "./editors.tsx";
import { NewManager, type Takes } from "./managers.tsx";
import { Choice, Face, Field, Icon } from "./parts.tsx";
import { StructurePicker } from "./views.tsx";
import { Write } from "./voice.tsx";
import { OwnAi, useProposal, Wants, type Proposal } from "./wants.tsx";

type Kit = Pick<Draft, "employees" | "jobs" | "rules" | "structure" | "coordinator">;
type Person = [name: string, role: string, about: string, jobs: [title: string, autonomy: Job["autonomy"], instructions: string, ask?: string][]];

const PLAN: Person[3][number] = [tr`Plan the day`, "auto", tr`Decide what matters most today, using what you know about the company and what is already done. Give work to the right colleagues and write what you decided, in a few lines.`];
const RESEARCH: Person = ["Leo", tr`Researcher`, tr`You are Leo, the researcher. You are curious and exact. You always say where a fact came from, and you say so when you can't find something.`, [
  [tr`Research a topic`, "auto", tr`Search for good and recent sources. Compare what they say. Write a one-page summary with links to the sources.`, tr`What should Leo research?`],
  [tr`Watch the competition`, "auto", tr`Find what similar companies did or announced in the last two weeks. Write the three things that matter most for us, with links.`]]];
function kit(people: Person[], rules: string[]): Kit {
  const employees = people.map(([name, role, instructions], i): Employee => ({ id: slug(name), name, role, instructions, color: COLORS[(i + 4) % 6], shape: SHAPES[(i + 4) % 6] }));
  const jobs = people.flatMap(([name, , , list]) => list.map(([title, autonomy, instructions, ask]): Job => ({
    id: slug(title), title, employee: slug(name), autonomy, maxCostUsd: 0.5, instructions, ...(ask ? { ask } : {}) })));
  return { employees, jobs, rules: rules.map((text) => ({ text, appliesTo: "everyone" })), structure: "coordinator", coordinator: employees[0].id };
}
const KITS: [string, string, () => Kit][] = [
  [tr`Content team`, tr`Finds ideas and writes posts and articles`, () => kit([
    ["Rosa", tr`Coordinator`, tr`You are Rosa, the coordinator. You are organized and brief. You don't do the work yourself, you give it to the right colleague with everything they need.`, [PLAN]], RESEARCH,
    ["Mia", tr`Writer`, tr`You are Mia, the writer. You write short, warm and clear texts, without clichés.`, [
      [tr`Write a post`, "review", tr`Pick one idea that helps our customers today. Write the post in at most 100 words.`],
      [tr`Write an article`, "review", tr`Search for what people ask about our subject. Pick the best topic and say which ones you dropped. Write the article in 500 to 700 words.`]]],
  ], [tr`Say where every number came from.`, tr`Never promise something the company didn't say it does.`])],
  [tr`Customer support`, tr`Prepares answers and spots repeated problems`, () => kit([
    ["Rosa", tr`Coordinator`, tr`You are Rosa, the coordinator. You keep the team calm and make sure no customer is forgotten.`, [PLAN]],
    ["Theo", tr`Support`, tr`You are Theo, from support. You are patient. You answer the question first, then say what the customer can do next.`, [
      [tr`Answer a customer`, "review", tr`Understand what the customer really needs. Write a kind answer in at most 100 words.`, tr`Paste the customer's message`],
      [tr`Prepare a difficult call`, "prepare", tr`Summarize the problem. List the options, with the good and bad side of each. Suggest how to start the conversation.`, tr`What happened with this customer?`]]],
    ["Ana", tr`Quality`, tr`You are Ana, from quality. You look for the cause behind a complaint.`, [
      [tr`Find the pattern in complaints`, "auto", tr`Group the messages by cause. Write the three most common causes and one idea to fix each.`, tr`Paste the messages`]]],
  ], [tr`Never promise a refund, a discount or a date. Ask the person first.`, tr`If the company's information doesn't answer the question, ask the person. Never guess.`])],
  [tr`Start from zero`, tr`One employee, and you build the rest`, () => ({ ...kit([["Sam", tr`Assistant`, tr`You are Sam, a helpful assistant. You are clear and brief.`, [[tr`Help with a task`, "review", tr`Understand the task. Do it, and say what you weren't sure about.`, tr`What do you need?`]]]], []), structure: "direct", coordinator: undefined })],
];

// The last two are there for who wants them. The team can start without.
const STEPS = [tr`Your goal`, tr`Team`, tr`Structure`, tr`Rules and limits`];
/** Usually the language of the screens. Somebody with an English screen may still write in another language. */
const guess = () => inEnglish(language() !== "en" ? language() : closest(navigator.languages, WRITTEN));

const isExample = (name: string) => EXAMPLE.test(name);
export function Welcome({ home, onOpen, onKey }: { home: Home; onOpen: (id: string, view?: string) => void; onKey: () => void }) {
  // What was typed before the person left to sign in with ChatGPT.
  const [left] = useState<{ name: string; language: string; wants: string } | undefined>(() => { const x = sessionStorage.getItem("setup"); sessionStorage.removeItem("setup"); return x ? JSON.parse(x) : undefined; });
  const [step, setStep] = useState(left ? 0 : -1);
  const [d, set] = useState<Draft>({ name: left?.name ?? "", about: "", language: left?.language ?? guess(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, dailyLimitUsd: 3, approveRules: true, structure: "direct", employees: [], jobs: [], rules: [] });
  const connected = isConnected(home);
  // Until the person chooses, a new company uses what is connected.
  const [ais, setAis] = useState<ReturnType<typeof startingAi>>();
  const using = ais ?? startingAi(home);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const change = (x: Partial<Draft>) => set((old) => ({ ...old, ...x }));
  const go = (n: number) => { setError(""); setStep(n); window.scrollTo(0, 0); };
  const [wants, setWants] = useState(left?.wants ?? "");
  const [wish, setWish] = useState("");
  const [why, setWhy] = useState("");
  const [own, setOwn] = useState(false);
  const [first, setFirst] = useState("");
  const got = (t: Proposal) => {
    const { about, why, first, ...team } = t;
    // The AI makes a short text about the company out of everything that was said. Every employee reads it, so long texts cost money each time.
    change({ ...team, about: about || (d.employees.length ? d.about : wants) }); setWhy((old) => why || old); setFirst((old) => old || first || ""); setWish(""); go(1);
  };
  /** Somebody leads this team, so it can start with a plan. */
  const plans = connected && !!coordinatorOf(d) && d.employees.length > 1;
  const setting = { name: d.name, about: d.employees.length ? d.about : "", language: d.language, team: { structure: d.structure, coordinator: d.coordinator, director: d.director, employees: d.employees, jobs: d.jobs, rules: d.rules } };
  const { ask, busy: proposing, error: problem } = useProposal(setting, got);
  const attempt = async (what: () => Promise<void>) => { setBusy(true); setError(""); try { await what(); } catch (e) { setError((e as Error).message); } setBusy(false); };

  const [next, setNext] = useState<{ after: Group; who: string[] }>();
  // Opens the company, and whoever leads the team already writes the plan for the first goal.
  const start = () => attempt(async () => {
    const { id } = await call("companies", { ...d, ...using, rules: d.rules.filter((r) => r.text.trim()) });
    if (!plans) return onOpen(id);
    // Without a plan the company still opens, and its board has the box to ask for one.
    await call(`companies/${id}/do`, { type: "plan", goal: first.trim() }).catch(() => {});
    onOpen(id, "board");
  });
  if (step < 0) return (
    <main className="hello">
      <div className="tongue"><LanguageSelect /></div>
      <Crowd />
      <h1>{tr`Run your own company of AI agents`}</h1>
      <p>{tr`You choose who works there, what they do and which rules they follow. They do the work, and you see everything.`}</p>
      <div className="row"><button className="btn main big" onClick={() => go(0)}>{tr`Create my company`}</button>
        {home.companies.filter((x) => !isExample(x.name)).map((x) => <button key={x.id} className="btn big" onClick={() => onOpen(x.id)}>{tr`Open ${x.name}`}</button>)}</div>
      {home.companies.some((x) => isExample(x.name)) && <p className="examples">{tr`Or look around in an example:`} {home.companies.filter((x) => isExample(x.name)).map((x, i) => <span key={x.id}>{i > 0 && ", "}<button className="link" onClick={() => onOpen(x.id)}>{x.name.replace(EXAMPLE, "")}</button></span>)}</p>}
    </main>
  );

  /** Changes who leads whom. A new manager with jobs first needs someone to take them. */
  const arrange = (after: Group, takes?: Takes) => { change(settle(d, after, takes)); setNext(undefined); };
  const propose = (after: Group) => { const who = handOver(d, after).map((x) => x.id); if (who.length) setNext({ after, who }); else arrange(after); };
  return (
    <main className="setup">
      <ol className="progress" aria-label={tr`Steps`}>{STEPS.slice(0, step > 1 ? 4 : 2).map((s, i) => <li key={s} aria-current={i === step ? "step" : undefined} className={i <= step ? "on" : ""}><button disabled={i >= step} onClick={() => go(i)}>{s}</button></li>)}</ol>
      {(error || problem) && <p className="banner" role="alert">{error || problem}</p>}

      {step < 2 && proposing}
      {step === 0 && !proposing && <form onSubmit={(e) => { e.preventDefault(); if (connected) ask(wants); else setOwn(true); }}>
        <h1>{tr`What do you want done?`}</h1>
        <div className="two"><Field label={tr`Name of the company`}><input autoFocus required maxLength={80} value={d.name} onChange={(e) => change({ name: e.target.value })} /></Field>
          <Field label={tr`Language the team writes in`}><select value={d.language} onChange={(e) => change({ language: e.target.value })}>{WRITTEN.map((l) => <option key={l} value={inEnglish(l)}>{nameHere(l)}</option>)}</select></Field></div>
        <Wants value={wants} onText={setWants} connected={connected} onAsk={() => ask(wants)} onKey={() => { const k = document.getElementById("keys"); k?.scrollIntoView({ behavior: "smooth", block: "center" }); k?.querySelector("input")?.focus({ preventScroll: true }); }} onOwn={() => setOwn(true)} label={tr`What does the company do, and what results do you want?`}
          placeholder={tr`For example: We sell handmade lamps online to people in small apartments. I want an article every week that brings people from Google, quick and kind answers for customers, and someone telling me what our competitors do.`} />
        <div className="row"><button type="button" className="btn big" onClick={(e) => { if (e.currentTarget.form!.querySelector("input")!.reportValidity()) { setFirst(wants); change({ about: wants, employees: [], jobs: [], rules: [], structure: "direct", coordinator: undefined, director: undefined }); go(1); } }}>{tr`Pick a ready-made team`}</button><button type="button" className="btn big" onClick={() => go(-1)}>{tr`Back`}</button></div>
      </form>}
      {step === 0 && !proposing && !connected && <div className="keybox" id="keys"><h3>{tr`To get a proposal here, connect Claude or ChatGPT`}</h3><p className="soft">{tr`One is enough. It stays on this computer.`}</p><ConnectAi home={home} onChange={onKey} onLeave={() => sessionStorage.setItem("setup", JSON.stringify({ name: d.name, language: d.language, wants }))} mix={false} /></div>}
      {own && <OwnAi setting={setting} wants={wants} onTeam={got} onClose={() => setOwn(false)} />}

      {step === 1 && !proposing && !d.employees.length && <>
        <h1>{tr`Pick a team for ${d.name}`}</h1>
        <div className="kits">
          {KITS.map(([name, hint, make]) => { const k = make(); return (
            <button key={name} className="kit" disabled={busy} onClick={() => { setWhy(""); change(k); }}><span className="faces">{k.employees.map((e) => <Face key={e.id} e={e} size={44} />)}</span><b>{name}</b><small>{hint}</small></button>); })}
        </div>
        <button className="btn big" onClick={() => go(0)}>{tr`Back`}</button>
      </>}
      {step === 1 && !proposing && d.employees.length > 0 && <>
        <h1>{tr`Meet your team`}</h1>
        <p className="lead">{why || tr`Change anything you like. You can also do it later.`}</p>
        {plans && <form id="begin" className="begin" onSubmit={(e) => { e.preventDefault(); start(); }}>
          <Field label={tr`What they do first`} hint={tr`${d.employees.find((e) => e.id === coordinatorOf(d))?.name} makes a plan for this. You read it, and nobody starts before your yes.`}>
            <Write rows={4} maxLength={4000} value={first} placeholder={tr`Say what you want to have at the end, and what you’ll use it for. Leave it empty and they decide what matters most.`} onText={setFirst} /></Field></form>}
        <p className="soft">{tr`They spend at most US$${d.dailyLimitUsd} a day${d.rules.length > 0 && tr`, and follow ${d.rules.length === 1 ? tr`one rule` : tr`${d.rules.length} rules`}`}.`} <button className="link" onClick={() => go(2)}>{tr`See or change how they work`}</button></p>
        <div className="row">{plans ? <button className="btn main big" form="begin" disabled={busy}>{tr`Make the plan`}</button> : <button className="btn main big" disabled={busy} onClick={start}>{tr`Open ${d.name}`}</button>}<button className="btn big" onClick={() => { setFirst(""); change({ employees: [], jobs: [], rules: [], structure: "direct", coordinator: undefined, director: undefined }); go(0); }}>{tr`Start over`}</button></div>
        <Crew d={d} about={{ name: d.name, text: d.about, onSave: (about) => { change({ about }); return Promise.resolve(true); } }} onChange={change} />
        {connected && <form className="wish" onSubmit={(e) => { e.preventDefault(); ask(wish.trim()); }}>
          <Write single required minLength={10} aria-label={tr`What should be different?`} placeholder={tr`Want something different? For example, add someone for Instagram`} maxLength={2000} value={wish} onText={setWish} />
          <button className="btn">{tr`Change the team`}</button></form>}
      </>}

      {step === 2 && <>
        <h1>{tr`How do they work together?`}</h1>
        <p className="lead">{tr`The app follows this chart. Employees only give work to the people they’re connected to.`}</p>
        <StructurePicker employees={d.employees} value={d} onChange={(t) => propose({ ...d, ...t })} onMove={(id, boss) => propose(moveUnder(d, id, boss))} />
        {d.employees.length > 1 && <p className="soft tip">{tr`Drag someone onto a colleague to change who they report to.`}</p>}
        <div className="row"><button className="btn main big" onClick={() => go(3)}>{tr`Next`}</button><button className="btn big" onClick={() => go(1)}>{tr`Back`}</button></div>
      </>}

      {step === 3 && <form onSubmit={(e) => { e.preventDefault(); start(); }}>
        <h1>{tr`What must they never forget?`}</h1>
        <p className="lead">{tr`Rules are numbered. When you ask why an employee did something, it points to the rule behind it.`}</p>
        <ol className="rules edit">{d.rules.map((r, i) => (
          <li key={i}><b>{i + 1}</b><div><RuleFields value={r} employees={d.employees} onChange={(v) => change({ rules: d.rules.map((x, n) => (n === i ? v : x)) })} /></div>
            <button type="button" className="icon" title={tr`Delete this rule`} aria-label={tr`Delete rule ${i + 1}`} onClick={() => change({ rules: d.rules.filter((_, n) => n !== i) })}><Icon name="trash" /></button></li>))}</ol>
        <button type="button" className="btn" onClick={() => change({ rules: [...d.rules, { text: "", appliesTo: "everyone" }] })}>{tr`Add a rule`}</button>
        <Choice label={tr`When an employee learns something that could be a rule`} value={d.approveRules ? "ask" : "auto"} onChange={(v) => change({ approveRules: v === "ask" })} options={[["ask", tr`I decide`, tr`You turn their message into a rule with one click. Recommended.`], ["auto", tr`Use it right away`, tr`Faster, but a bad rule can spread before you see it.`]]} />
        {[home.claude, home.chatgpt, home.deepseek].filter(Boolean).length > 1 && <AiChoice value={using} leads={d.structure === "coordinator" || d.structure === "director"} onChange={setAis} />}
        <Field label={tr`Most to spend in a day (US$)`} hint={tr`No work starts if it could pass this limit.`}><input type="number" min={0.1} max={100} step={0.1} required value={d.dailyLimitUsd} onChange={(e) => change({ dailyLimitUsd: +e.target.value })} /></Field>
        <div className="row"><button className="btn main big" disabled={busy}>{plans ? tr`Make the plan` : tr`Open ${d.name}`}</button><button type="button" className="btn big" onClick={() => go(2)}>{tr`Back`}</button></div>
      </form>}

      {next && <NewManager before={d} after={next.after} who={next.who} onClose={() => setNext(undefined)} onConfirm={(takes) => arrange(next.after, takes)} />}
    </main>
  );
}

const Crowd = () => (
  <OrgChart small team={{ structure: "coordinator", coordinator: "a", employees: ["Rosa", "Leo", "Mia", "Theo"].map((name, i) => ({ id: "abcd"[i], name, role: [tr`Coordinator`, tr`Researcher`, tr`Writer`, tr`Support`][i], color: COLORS[[4, 5, 0, 1][i]], shape: SHAPES[[4, 5, 0, 1][i]], instructions: "" })) }}
    moving={[["you", "a"], ["a", "b"], ["d", "a"]]} />
);
