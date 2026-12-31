// The plan: what the team will do, when and why. It sits on top of the board, and nothing in it starts before the person says yes.
import { listed, tr } from "../../shared/language.ts";
import { useEffect, useRef, useState } from "react";
import { aiFor, below, clock, coordinatorOf, headline, leaders, moment, needs, type Company, type Employee, type Plan, type PlanLine } from "../../shared/model.ts";
import { ANY_GOAL, before, closes, leadsTo, lineCost, linesOf, lineState, planCost, planMinutes, progress, settled as settledIn } from "../../shared/plan.ts";
import { useOffice } from "./api.ts";
import { DAY_NAMES, Dialog, Face, Field, Icon, nameOf, usd, when, SHORT_DAYS } from "./parts.tsx";
import { daysText } from "./routines.tsx";
import { Write } from "./voice.tsx";

const faceOf = (c: Company, id: string) => c.employees.find((e) => e.id === id);
const dayAfter = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The place for plans: the one to decide about, the one that runs, and a box for the next one. */
export function Plans({ by }: { /** Who the person wants a plan from. */ by?: string }) {
  const { c, open } = useOffice();
  const lead = leaders(c);
  const open_ = c.plans.find((p) => p.status === "working" || p.status === "ready");
  // Feedback on a report gets its own plan, next to the one that runs.
  const all = c.plans.filter((p) => p.status === "approved" && !p.endedAt), running = all[0] as Plan | undefined;
  const older = c.plans.filter((p) => !all.includes(p) && p.status === "approved");
  const [asking, setAsking] = useState(false);
  const [past, setPast] = useState<Plan>();
  if (!lead.length) return null;
  // Once everything there is done, the next thing to ask is what counts.
  const settled = !!running && all.every((p) => settledIn(c, p));
  const starts = asking || !!by || !running;
  return (
    <section className="planspace" aria-label={tr`Plan`}>
      {open_ ? <PlanView key={open_.id} plan={open_} /> : starts && <NewPlan key={by} by={by && lead.includes(by) ? by : coordinatorOf(c) ?? lead[0]} replaces={running} onClose={running ? () => { setAsking(false); if (by) open("board"); } : undefined} />}
      {all.map((p) => <PlanView key={p.id} plan={p} closed={!!open_} />)}
      {settled && !open_ && !starts && <NewPlan key={`after-${running.id}`} by={coordinatorOf(c) ?? lead[0]} next />}
      {(older.length > 0 || (running && !open_ && !starts && !settled)) && <div className="row">
        {running && !open_ && !starts && !settled && <button className="btn" onClick={() => setAsking(true)}>{tr`Make the next plan`}</button>}
        {older.length > 0 && <details className="older"><summary>{tr`Earlier plans (${older.length})`}</summary>{older.slice(0, 20).map((p) => <button key={p.id} className="link" onClick={() => setPast(p)}>{tr(p.goal)}, {when(c, p.at)}</button>)}</details>}
      </div>}
      {past && <Dialog title={tr`Earlier plan`} wide="full" onClose={() => setPast(undefined)}><PlanView plan={past} /></Dialog>}
    </section>
  );
}

function NewPlan({ by, replaces, next, onClose }: { by: string; replaces?: Plan; /** The last plan is done. */ next?: boolean; onClose?: () => void }) {
  const { c, act } = useOffice();
  const [goal, setGoal] = useState("");
  const [who, setWho] = useState(by);
  const [busy, setBusy] = useState(false);
  const able = leaders(c).filter((id) => below(c, id).length);
  return (
    <form className="newplan" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const ok = await act({ type: "plan", by: who, goal }); setBusy(false); if (ok) onClose?.(); }}>
      <h2>{next ? tr`What’s next?` : tr`What should the team get done?`}</h2>
      <div className="composer"><Write rows={2} value={goal} onText={setGoal} aria-label={tr`What the plan is for`} placeholder={tr`Leave it empty and ${nameOf(c, who)} decides what matters most. Or say what to focus on, such as new customers.`} />
        <div className="tools"><button className="btn main" disabled={busy}>{tr`Make a plan`}</button>
          {able.length > 1 && <select className="chip" aria-label={tr`Who plans`} value={who} onChange={(e) => setWho(e.target.value)}>{able.map((id) => <option key={id} value={id}>{tr`${nameOf(c, id)} plans`}</option>)}</select>}
          {onClose && <button type="button" className="btn quiet" onClick={onClose}>{tr`Cancel`}</button>}
          <small>{replaces ? tr`The current plan goes on until you approve the new one.` : tr`You read it first. Nobody starts before your yes.`}</small></div></div>
    </form>
  );
}

const around = (m: number) => (m < 4 ? tr`a few minutes` : tr`${Math.round(m / 5) * 5 || 5} minutes`);
/** Nobody watches for a quarter of an hour. So the computer says when something arrives, if the person wants that. */
function TellMe() {
  const can = typeof Notification !== "undefined";
  const [is, set] = useState(can ? Notification.permission : "denied");
  if (is === "granted") return <small>{tr`Your computer tells you when it’s ready.`}</small>;
  return is === "default" ? <button className="btn" onClick={() => Notification.requestPermission().then(set)}>{tr`Tell me when it’s ready`}</button> : null;
}
const STATE = { routine: tr`Repeats`, off: tr`Routine deleted`, next: tr`In line`, working: tr`Working`, asks: tr`Needs you`, done: tr`Done`, failed: tr`Couldn’t finish`, stopped: tr`Stopped`, problem: tr`Couldn’t start`, ended: tr`Not started`, blocked: tr`On hold`, later: "" };
const list = (names: string[]) => listed(new Set(names));

/** After the yes, everyone in the plan flies to their place on the Team page, where the person sees them start. The page doesn't change before that, so nothing blinks in between. */
async function toTheTeam(plan: HTMLElement, ids: string[], start: () => Promise<boolean>) {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches || !document.startViewTransition;
  if (still) return void await start();
  const named: HTMLElement[] = [];
  const name = (el: Element | null | undefined, id: string) => { if (el) { (el as HTMLElement).style.viewTransitionName = `goes-${id}`; named.push(el as HTMLElement); } };
  const clear = () => { for (const el of named.splice(0)) el.style.viewTransitionName = ""; };
  // The one who leads stands at the top of the plan, and the others next to "What each person does".
  const [lead, ...others] = ids, small = plan.querySelectorAll(".parts .faces .face");
  name(plan.querySelector("header .face"), lead);
  others.forEach((id, i) => name(small[i], id));
  const change = document.startViewTransition(async () => {
    const there = new Promise((done) => addEventListener("hashchange", done, { once: true }));
    const ok = await start();
    clear();
    if (!ok) return;
    await there;
    await new Promise((done) => setTimeout(done, 60)); // Until the Team page is drawn.
    scrollTo(0, 0);
    for (const el of document.querySelectorAll<HTMLElement>(".stage [data-who]")) if (ids.includes(el.dataset.who!)) name(el.querySelector(".face"), el.dataset.who!);
  });
  // A browser may skip the movement, for example in a hidden window. The page still changes.
  change.ready.catch(() => {});
  await change.updateCallbackDone.catch(() => {});
  await change.finished.catch(() => {});
  clear();
}

/** The leader says in a few words how it will work. The full list is one click away, and the conversation is below. */
export function PlanView({ plan, closed }: { plan: Plan; closed?: boolean }) {
  const { c, act, open, now, onPlan } = useOffice();
  const free = onPlan && plan.lines.every((l) => l.removed || aiFor(c, l.employee, { closes: closes(plan, l) }) === "chatgpt");
  const name = nameOf(c, plan.by);
  const lines = linesOf(plan), gone = plan.lines.filter((l) => l.removed);
  const busy = plan.status === "working", ready = plan.status === "ready" || busy, approved = plan.status === "approved";
  const p = progress(c, plan), cost = planCost(c, plan);
  // A new plan ends the others. One about a report leaves them alone.
  const lost = ready && !plan.about ? c.plans.filter((x) => x.status === "approved" && !x.endedAt).reduce((n, x) => n + progress(c, x).left, 0) : 0;
  const people = [...new Set(lines.map((l) => l.employee))];
  const results = approved ? lines.filter((l) => !l.repeats && !lines.some((x) => needs(x).includes(l.id))).map((l) => ({ l, s: lineState(c, plan, l) })).filter(({ s }) => s.run && (s.is === "done" || s.is === "asks")) : [];
  const left = lines.some((l) => !c.employees.some((e) => e.id === l.employee));
  // The list opens by itself only when something in it needs the person.
  const trouble = left || (approved && !plan.endedAt && lines.some((l) => ["blocked", "problem", "failed"].includes(lineState(c, plan, l).is)));
  // While they work, this is where the person sees how far everyone is.
  const going = approved && !plan.endedAt && lines.some((l) => ["next", "working", "later"].includes(lineState(c, plan, l).is));
  const [shown, setShown] = useState(trouble || going);
  useEffect(() => { if (trouble || going) setShown(true); }, [trouble, going]);
  const minutes = planMinutes(c, plan), rest = Math.ceil(minutes - (+now - +new Date(plan.approvedAt ?? now)) / 60_000);

  const asks = plan.questions ?? [];
  /** Something went wrong before the leader could say anything, so there is nothing to talk about. */
  const unwritten = !!plan.error && !plan.lines.length && !plan.talk.length;
  // By question, because the list changes while they talk about the plan.
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [extra, setExtra] = useState(plan.extra ?? "");
  const box = useRef<HTMLDivElement>(null);
  const [starting, setStarting] = useState(false);
  const approve = async () => {
    setStarting(true);
    await toTheTeam(box.current!, [plan.by, ...people.slice(0, 6)], async () => { const ok = !!await act({ type: "planApprove", plan: plan.id, answers: given, extra }); if (ok) open("team"); return ok; });
    setStarting(false);
  };
  const given = asks.map((q) => answers[q.ask] ?? q.answer ?? "");

  if (busy && (plan.yes || !plan.talk.length)) return (
    <div className="writing" role="status"><Face e={faceOf(c, plan.by)} size={56} working /><div><h2>{plan.yes ? tr`${name} is telling everyone what you said` : tr`${name} is writing the plan`}</h2><p className="soft">{tr(plan.goal)}</p>{!plan.yes && <p className="soft">{tr`This takes about a minute. Nobody starts before your yes.`}</p>}</div>
      <button className="btn" onClick={() => act({ type: "planStop", plan: plan.id })}>{tr`Cancel`}</button></div>
  );
  return (
    <div ref={box} className={`theplan ${ready ? "asks" : ""}`}>
      <header><Face e={faceOf(c, plan.by)} size={52} />
        <div><h2>{tr`${name}’s plan`}</h2><p className="is">{ready ? lines.length ? tr`Nothing starts before your yes` : unwritten ? tr`Not written yet` : tr`${name} needs an answer from you first` : `${plan.endedAt ? tr`Finished or replaced` : tr`Approved`} ${when(c, plan.endedAt ?? plan.approvedAt ?? plan.at)}`}</p></div>
        {approved && p.all > 0 && <div className="far"><b>{tr`${p.done} of ${p.all} done`}</b><span className="gauge" aria-hidden="true"><i style={{ width: `${(p.done / p.all) * 100}%` }} /></span></div>}
      </header>
      {!closed && <>
        {plan.summary && lines.length > 0 && <p className="tweet">{plan.summary}</p>}
        <p className="asked" title={tr(plan.goal)}>{plan.about ? tr`You said about “${plan.about.title}”: ${plan.goal}` : plan.goal === ANY_GOAL ? tr`You left the choice to ${name}` : tr`You asked for: ${plan.goal}`}</p>
        {going && <div className="wait"><p><b>{rest > 0 ? tr`Ready in about ${around(rest)}.` : tr`It takes a little longer than usual.`}</b> {tr`You can do something else meanwhile. Only keep the app open and your computer awake.`}</p><TellMe /></div>}
        {results.map(({ l, s }) => <div key={l.id} className="first"><span><b>{s.is !== "asks" ? s.run!.unread ? tr`Your result is ready.` : tr`Your result.` : s.run!.waiting?.kind === "question" ? tr`${nameOf(c, s.run!.employee)} has a question.` : tr`Your result is ready for your yes.`}</b> {headline(s.run!)}</span><button className="btn main" onClick={() => open(`inbox/${s.run!.id}`)}>{s.run!.waiting?.kind === "question" ? tr`Answer` : tr`Read it`}</button></div>)}
        {plan.error && <p className="banner" role="alert">{plan.error} {ready && <button className="link" onClick={() => act({ type: "planAgain", plan: plan.id })}>{tr`Try again`}</button>}</p>}
        {ready && lines.length > 0 && <section className="asks3" aria-label={tr`Questions`}><h3>{tr`What only you know`}</h3><p className="soft">{tr`Your answers make the result fit you better. You can also leave them empty.`}</p>
          {asks.map((q, i) => <Question key={q.ask} q={q} disabled={busy} value={given[i]} onValue={(t) => setAnswers((all) => ({ ...all, [q.ask]: t }))} />)}
          <Field label={tr`Is there anything else they should know?`}><Write rows={2} disabled={busy} value={extra} placeholder={tr`For example who it’s for, a budget, a date, or something somebody needs`} onText={setExtra} /></Field></section>}
        {lines.length > 0 && <details className="parts" open={shown} onToggle={(e) => setShown(e.currentTarget.open)}>
          <summary><b>{tr`What each person does`}</b><span className="faces" aria-hidden="true">{people.slice(0, 6).map((id) => <Face key={id} e={faceOf(c, id)} size={24} />)}</span><small>{lines.length === 1 ? tr`1 part` : tr`${lines.length} parts`}, {people.length === 1 ? tr`1 person` : tr`${people.length} people`}</small></summary>
          <Lines plan={plan} lines={lines} free={ready && !busy} />
          {ready && gone.length > 0 && <p className="soft">{tr`You removed`} {gone.map((l, i) => <span key={l.id}>{i > 0 && ", "}“{l.title}” <button className="link" disabled={busy} onClick={() => act({ type: "planRemove", plan: plan.id, line: l.id, back: true })}>{tr`Bring back`}</button></span>)}</p>}
        </details>}
        {!!plan.good?.length && lines.length > 0 && <details className="parts tests"><summary><b>{tr`What makes it a good result`}</b><small>{tr`${plan.good.length} ${plan.good.length === 1 ? tr`test` : tr`tests`} it has to pass`}</small></summary>
          {plan.aim && <p>{plan.aim}</p>}<ul>{plan.good.map((g) => <li key={g}>{g}</li>)}</ul>{ready && <p className="soft">{tr`Something else matters more to you? Tell ${name} below.`}</p>}</details>}
        {ready && <>
          <div className="decide">{lines.length > 0 && <button className="btn main big" disabled={left || busy || starting} onClick={approve}>{tr`Approve the plan`}</button>}
            <button className="btn quiet" disabled={busy} onClick={() => act({ type: "planDrop", plan: plan.id })}>{tr`Drop it`}</button>
            {lines.length > 0 && <p>{free ? tr`It uses your ChatGPT plan` : <>{tr`About ${cost.once > 0 && usd(cost.once)}${cost.once > 0 && cost.weekly > 0 && tr`, and then about `}${cost.weekly > 0 && tr`${usd(cost.weekly)} a week for what repeats`}`}</>}{minutes > 0 && tr`, and ready in about ${around(minutes)}`}.{lost > 0 && tr` It replaces the current plan, so ${lost === 1 ? tr`one thing there that hasn’t started won’t start` : tr`${lost} things there that haven’t started won’t start`}.`}{ready && !plan.about && !!plan.good?.length && lines.some((l) => closes(plan, l) && needs(l).length > 1) && tr` Before the last part, ${name} checks if something is missing, and can add up to two pieces of work.`}{left && tr` Someone in it left the team, so change that part first.`}</p>}</div>
          {!unwritten && <Talk plan={plan} busy={busy} answers={given} extra={extra} />}
        </>}
        {approved && (asks.length > 0 || plan.extra) && <details className="older"><summary>{tr`What you told ${name}`}</summary><ul>{asks.map((q) => <li key={q.ask}>{q.ask} <b>{q.answer || tr`You didn’t say. Assumed: ${q.assume}`}</b></li>)}{plan.extra && <li><b>{plan.extra}</b></li>}</ul></details>}
        {approved && plan.talk.length > 0 && <details className="older"><summary>{tr`What you and ${name} said`}</summary><Said plan={plan} /></details>}
        {approved && !plan.endedAt && p.left > 0 && <button className="link end" onClick={() => act({ type: "planEnd", plan: plan.id })}>{tr`End this plan, so the rest won’t start`}</button>}
      </>}
    </div>
  );
}

/** Most answers are one click. "Other" opens a box for the rest. */
function Question({ q, value, disabled, onValue }: { q: NonNullable<Plan["questions"]>[number]; value: string; disabled: boolean; onValue: (text: string) => void }) {
  const options = [q.assume, ...(q.others ?? [])].filter(Boolean);
  const [other, setOther] = useState(!options.length || (!!value && !options.includes(value)));
  const [own, setOwn] = useState(other ? value : ""); // Stays while the person tries another answer.
  const [clicked, setClicked] = useState(false);
  const write = (text: string) => { setOwn(text); onValue(text); };
  return (
    <div className="question" role="group" aria-label={q.ask}><b>{q.ask}</b>
      {options.length > 0 && <div className="row">
        {options.map((o) => <button type="button" key={o} className="chip" disabled={disabled} aria-pressed={!other && value === o} onClick={() => { setOther(false); onValue(!other && value === o ? "" : o); }}>{o}{o === q.assume && <small>{tr`if you don’t choose`}</small>}</button>)}
        <button type="button" className="chip" disabled={disabled} aria-pressed={other} aria-expanded={other} onClick={() => { setOther(!other); setClicked(true); onValue(other ? "" : own); }}>{tr`Other`}</button></div>}
      {other && <Write rows={1} autoFocus={clicked} disabled={disabled} value={own} aria-label={q.ask} placeholder={q.assume && tr`If you don’t say: ${q.assume}`} onText={write} />}
    </div>
  );
}

function Lines({ plan, lines, free }: { plan: Plan; lines: PlanLine[]; /** The person can still change them. */ free: boolean }) {
  const { c, act, open, now, onPlan } = useOffice();
  const [edit, setEdit] = useState<PlanLine>();
  const today = clock(c.timezone, now).day, approved = plan.status === "approved";
  const dayText = (day: string) => (day === today ? tr`Today` : day === dayAfter(today, 1) ? tr`Tomorrow` : `${DAY_NAMES[new Date(`${day}T12:00:00Z`).getUTCDay()]} ${+day.slice(8)}`);
  /** In words, because the work goes from one person to the next, and not by the calendar. */
  const starts = (l: PlanLine): [string, string] => {
    const routine = l.repeats ? c.jobs.find((j) => j.id === l.job)?.schedule : undefined;
    if (l.repeats) return [tr`Repeats`, `${daysText(l.days)}, ${l.time}${!approved && routine?.on ? tr`. Replaces ${daysText(routine.days)}, ${routine.time}` : ""}`];
    const first = before(plan, l), dated = l.day && moment(c.timezone, l.day, l.time) > now ? `${dayText(l.day)}, ${l.time}` : "";
    if (first.length) return [tr`After ${list(first.map((x) => nameOf(c, x.employee)))}`, tr`When ${list(first.map((x) => `“${x.title}”`))} ${first.length > 1 ? tr`are` : tr`is`} done${dated && tr`, not before ${dated}`}`];
    return dated ? [dated, tr`The day you wanted`] : [tr`Right away`, approved ? "" : tr`As soon as you say yes`];
  };
  return <>
    <div className="planlines" role="table" aria-label={tr`What is in the plan`}>
      <div role="row" className="head"><span role="columnheader">{tr`What and why`}</span><span role="columnheader">{tr`Who`}</span><span role="columnheader">{tr`When`}</span><span role="columnheader">{approved ? tr`How it’s going` : tr`About`}</span><span role="columnheader" aria-label={tr`Change or remove`} /></div>
      {lines.map((l) => {
        const s = approved ? lineState(c, plan, l) : undefined;
        const cost = lineCost(c, l, plan), [start, more] = starts(l);
        const again = s && !plan.endedAt && ["later", "blocked", "problem", "failed", "stopped"].includes(s.is);
        return (
          <div role="row" key={l.id} className={s?.is}>
            <span role="cell" className="what"><b>{l.title}</b><small>{l.why}</small>{lines.some((x) => x.gaps?.added?.includes(l.id)) && <small className="added">{tr`Added after the first results`}</small>}{l.gaps?.text && <small>{nameOf(c, plan.by)}: {l.gaps.text}</small>}{l.problem && s?.is === "problem" && <small className="bad">{l.problem}</small>}
              <details><summary>{tr`What ${nameOf(c, l.employee)} is asked`}</summary><p>{l.brief}</p>{!l.job && !approved && <p className="soft">{tr`This is new for ${nameOf(c, l.employee)}. Your yes adds it to their jobs.`}</p>}</details></span>
            <span role="cell" className="who"><Face e={faceOf(c, l.employee)} size={28} />{nameOf(c, l.employee)}</span>
            <span role="cell" className="when"><b className={l.repeats ? "again" : ""}>{start}</b>{more && <small>{more}</small>}</span>
            <span role="cell" className="how">{s ? s.run ? <button className={`state ${s.is}`} onClick={() => open(s.is === "asks" ? `inbox/${s.run!.id}` : `work/${s.run!.id}`)}>{s.is === "done" && <Icon name="check" size={15} />}{STATE[s.is]}</button>
                : s.is === "routine" ? <button className="state" onClick={() => open("routines")}>{tr`Repeats`}</button>
                  : <span className={`state ${s.is}`}>{s.is === "later" && l.gaps?.open ? tr`${nameOf(c, plan.by)} checks the results` : s.is === "later" ? (s.after ? tr`Waits for ${nameOf(c, s.after.employee)}` : tr`Not yet`) : STATE[s.is]}</span>
              : <span title={cost.guess ? tr`A guess, because nobody did this before` : tr`What it cost the last times`}>{onPlan && aiFor(c, l.employee, { closes: closes(plan, l) }) === "chatgpt" ? tr`On your plan` : usd(cost.usd)}{l.repeats && l.days.length > 1 ? <small>{tr`${l.days.length} times a week`}</small> : null}</span>}
              {s?.is === "blocked" && <small>{tr`“${s.after!.title}” didn’t work out`}</small>}</span>
            <span role="cell" className="tools">{!approved && <><button className="icon plain" disabled={!free} title={tr`Change`} aria-label={tr`Change “${l.title}”`} onClick={() => setEdit(l)}><Icon name="pencil" size={16} /></button><button className="icon plain" disabled={!free} title={tr`Remove`} aria-label={tr`Remove “${l.title}”`} onClick={() => act({ type: "planRemove", plan: plan.id, line: l.id })}><Icon name="trash" size={16} /></button></>}
              {again && <button className="link" onClick={() => act({ type: "planStart", plan: plan.id, line: l.id })}>{s!.is === "failed" || s!.is === "stopped" ? tr`Try again` : tr`Start now`}</button>}
              {s && !plan.endedAt && ["later", "blocked", "problem"].includes(s.is) && <button className="icon plain" title={tr`Remove`} aria-label={tr`Remove “${l.title}”`} onClick={() => act({ type: "planRemove", plan: plan.id, line: l.id })}><Icon name="trash" size={16} /></button>}</span>
          </div>
        );
      })}
    </div>
    {edit && <LineForm plan={plan} line={edit} onClose={() => setEdit(undefined)} />}
  </>;
}

function Said({ plan, busy }: { plan: Plan; busy?: boolean }) {
  const { c } = useOffice();
  const face = faceOf(c, plan.by), name = nameOf(c, plan.by);
  return (
    <ol className="chat">
      {plan.talk.map((t, i) => t.by === "you" ? <li key={i} className="mine"><p aria-label={tr`You: ${t.text}`}>{t.text}</p></li>
        : <li key={i} className="theirs"><Face e={face} size={34} /><div><b>{name}</b><p>{t.text}</p></div></li>)}
      {busy && <li className="theirs" role="status"><Face e={face} size={34} working /><div><b>{name}</b><p className="typing" aria-label={tr`${name} is changing the plan`}><i /><i /><i /></p></div></li>}
    </ol>
  );
}
/** The person and the leader talk about the plan here, for as many rounds as they like. */
function Talk({ plan, busy: writing, answers, extra }: { plan: Plan; busy: boolean; answers: string[]; extra: string }) {
  const { c, act } = useOffice();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const name = nameOf(c, plan.by);
  return (
    <div className="talk">
      <Said plan={plan} busy={writing} />
      <form className="composer" onSubmit={async (e) => { e.preventDefault(); setSending(true); if (await act({ type: "planTalk", plan: plan.id, text, answers, extra })) setText(""); setSending(false); }}>
        <Write required rows={2} value={text} onText={setText} aria-label={tr`Talk with ${name} about the plan`} placeholder={plan.lines.length ? tr`Ask ${name} why, or say what should change. For example: less writing, more about customers who left` : tr`Answer ${name}`} />
        <div className="tools">{writing ? <button type="button" className="btn" onClick={() => act({ type: "planStop", plan: plan.id })}>{tr`Cancel`}</button> : <button className="btn" disabled={sending || !text.trim()}>{tr`Send to ${name}`}</button>}</div>
      </form>
    </div>
  );
}

type Mode = "now" | "after" | "day" | "week";
const MODES: [Mode, string][] = [["now", tr`Right away`], ["after", tr`After other work`], ["day", tr`On a day`], ["week", tr`Every week`]];
function LineForm({ plan, line, onClose }: { plan: Plan; line: PlanLine; onClose: () => void }) {
  const { c, act, now } = useOffice();
  const [l, set] = useState(line);
  const today = clock(c.timezone, now).day;
  const people = below(c, plan.by).map((id) => faceOf(c, id)!).filter(Boolean) as Employee[];
  // What this part can wait for: not itself, and nothing that already waits for it.
  const others = linesOf(plan).filter((x) => !x.repeats && !leadsTo(plan, x, line.id));
  const [mode, setMode] = useState<Mode>(line.repeats ? "week" : before(plan, line).length ? "after" : line.day ? "day" : "now");
  const pick = (m: Mode) => { setMode(m); set({ ...l, repeats: m === "week", days: m === "week" && !l.days.length ? [1] : l.days, day: m === "day" ? today : "", time: l.time || "09:00", after: m === "after" ? others.slice(0, 1).map((x) => x.id) : [] }); };
  const wait = (id: string) => set({ ...l, after: needs(l).includes(id) ? needs(l).filter((x) => x !== id) : [...needs(l), id] });
  const day = (n: number) => set({ ...l, days: l.days.includes(n) ? l.days.filter((x) => x !== n) : [...l.days, n].sort() });
  return (
    <Dialog title={tr`Change this part of the plan`} onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "planLine", plan: plan.id, line: l })) onClose(); }}>
        <Field label={tr`What`}><input required maxLength={120} value={l.title} onChange={(e) => set({ ...l, title: e.target.value })} /></Field>
        <Field label={tr`Who`}><select value={l.employee} onChange={(e) => set({ ...l, employee: e.target.value })}>{!people.some((e) => e.id === l.employee) && <option value={l.employee}>{tr`Choose someone`}</option>}{people.map((e) => <option key={e.id} value={e.id}>{e.name}, {e.role}</option>)}</select></Field>
        <Field label={tr`What ${nameOf(c, l.employee)} is asked`}><Write required rows={6} value={l.brief} onText={(brief) => set({ ...l, brief })} /></Field>
        <fieldset className="routine"><legend>{tr`When`}</legend>
          <div className="row">{MODES.filter(([m]) => m !== "after" || others.length > 0).map(([m, label]) => <button type="button" key={m} className="chip" aria-pressed={mode === m} onClick={() => mode !== m && pick(m)}>{label}</button>)}</div>
          {mode === "after" && <div className="waits">{others.map((x) => <label key={x.id}><input type="checkbox" checked={needs(l).includes(x.id)} onChange={() => wait(x.id)} /><Face e={faceOf(c, x.employee)} size={24} /><span>{x.title}</span></label>)}</div>}
          {(mode === "week" || mode === "day") && <div className="row">{mode === "week" ? [1, 2, 3, 4, 5, 6, 0].map((n) => <button type="button" key={n} className="chip" aria-pressed={l.days.includes(n)} onClick={() => day(n)}>{SHORT_DAYS[n]}</button>)
            : <input type="date" required aria-label={tr`Day`} min={today} max={dayAfter(today, 60)} value={l.day} onChange={(e) => set({ ...l, day: e.target.value })} />}
            <input type="time" required aria-label={tr`Time`} value={l.time} onChange={(e) => set({ ...l, time: e.target.value })} /></div>}</fieldset>
        <div className="row"><button className="btn main" disabled={(mode === "week" && !l.days.length) || (mode === "after" && !needs(l).length)}>{tr`Save`}</button><button type="button" className="btn" onClick={onClose}>{tr`Cancel`}</button></div>
      </form>
    </Dialog>
  );
}
