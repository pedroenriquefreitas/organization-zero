// The plan: what the team will do, when and why. It sits on top of the board, and nothing in it starts before the person says yes.
import { useEffect, useState } from "react";
import { below, clock, coordinatorOf, DAYS, leaders, moment, type Company, type Employee, type Plan, type PlanLine } from "../../shared/model.ts";
import { ANY_WEEK, lineCost, linesOf, lineState, planCost, progress } from "../../shared/plan.ts";
import { useOffice } from "./api.ts";
import { DAY_NAMES, Dialog, Face, Field, Icon, nameOf, usd, when } from "./parts.tsx";
import { daysText } from "./routines.tsx";
import { Write } from "./voice.tsx";

const faceOf = (c: Company, id: string) => c.employees.find((e) => e.id === id);
const dayAfter = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The place for plans: the one to decide about, the one that runs, and a box for the next one. */
export function Plans({ by }: { /** Who the person wants a plan from. */ by?: string }) {
  const { c, live, open } = useOffice();
  const lead = leaders(c);
  const open_ = c.plans.find((p) => p.status === "working" || p.status === "ready");
  const running = c.plans.find((p) => p.status === "approved" && !p.endedAt);
  const older = c.plans.filter((p) => p !== running && p.status === "approved");
  const [asking, setAsking] = useState(false);
  const [past, setPast] = useState<Plan>();
  const [closed, setClosed] = useState(false);
  if (!lead.length || (!live && !c.plans.length)) return null;
  const starts = asking || !!by || !running;
  return (
    <section className="planspace" aria-label="Plan">
      {open_ ? <PlanView plan={open_} /> : live && starts && <NewPlan key={by} by={by && lead.includes(by) ? by : coordinatorOf(c) ?? lead[0]} replaces={running} onClose={running ? () => { setAsking(false); if (by) open("board"); } : undefined} />}
      {running && <PlanView plan={running} closed={closed || !!open_} onClose={open_ ? undefined : () => setClosed(!closed)} />}
      {(older.length > 0 || (live && running && !open_ && !starts)) && <div className="row">
        {live && running && !open_ && !starts && <button className="btn" onClick={() => setAsking(true)}>Make the next plan</button>}
        {older.length > 0 && <details className="older"><summary>Earlier plans ({older.length})</summary>{older.slice(0, 20).map((p) => <button key={p.id} className="link" onClick={() => setPast(p)}>{p.goal}, {when(c, p.at)}</button>)}</details>}
      </div>}
      {past && <Dialog title="Earlier plan" wide="full" onClose={() => setPast(undefined)}><PlanView plan={past} /></Dialog>}
    </section>
  );
}

function NewPlan({ by, replaces, onClose }: { by: string; replaces?: Plan; onClose?: () => void }) {
  const { c, act } = useOffice();
  const [goal, setGoal] = useState("");
  const [who, setWho] = useState(by);
  const [busy, setBusy] = useState(false);
  const able = leaders(c).filter((id) => below(c, id).length);
  return (
    <form className="newplan" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const ok = await act({ type: "plan", by: who, goal }); setBusy(false); if (ok) onClose?.(); }}>
      <h2>What should the team get done this week?</h2>
      <div className="composer"><Write rows={2} value={goal} onText={setGoal} aria-label="What the plan is for" placeholder={`Leave it empty and ${nameOf(c, who)} decides what matters most. Or say what to focus on, such as new customers.`} />
        <div className="tools"><button className="btn main" disabled={busy}>{goal.trim() ? "Make a plan" : ANY_WEEK}</button>
          {able.length > 1 && <select className="chip" aria-label="Who plans" value={who} onChange={(e) => setWho(e.target.value)}>{able.map((id) => <option key={id} value={id}>{nameOf(c, id)} plans</option>)}</select>}
          {onClose && <button type="button" className="btn quiet" onClick={onClose}>Cancel</button>}
          <small>{replaces ? "The current plan goes on until you approve the new one." : "You read it first. Nobody starts before your yes."}</small></div></div>
    </form>
  );
}

const STATE = { routine: "Repeats", off: "Routine deleted", next: "In line", working: "Working", asks: "Needs you", done: "Done", failed: "Couldn’t finish", stopped: "Stopped", problem: "Couldn’t start", ended: "Not started", blocked: "On hold", later: "" };

export function PlanView({ plan, closed, onClose }: { plan: Plan; closed?: boolean; onClose?: () => void }) {
  const { c, act, live, open, now } = useOffice();
  const [edit, setEdit] = useState<PlanLine>();
  const name = nameOf(c, plan.by);
  const lines = linesOf(plan), gone = plan.lines.filter((l) => l.removed);
  const today = clock(c.timezone, now).day;
  const ready = plan.status === "ready", approved = plan.status === "approved";
  const p = progress(c, plan);
  const running = ready ? c.plans.find((x) => x.status === "approved" && !x.endedAt) : undefined;
  const lost = running ? progress(c, running).left : 0;
  const dayText = (day: string) => (day === today ? "Today" : day === dayAfter(today, 1) ? "Tomorrow" : `${DAY_NAMES[new Date(`${day}T12:00:00Z`).getUTCDay()]} ${+day.slice(8)}`);
  const fails = lines.some((l) => !c.employees.some((e) => e.id === l.employee));

  if (plan.status === "working") return (
    <div className="writing" role="status"><Face e={faceOf(c, plan.by)} size={56} working /><div><h2>{plan.lines.length ? `${name} is changing the plan` : `${name} is writing the plan`}</h2><p className="soft">{plan.goal}</p></div>
      {live && <button className="btn" onClick={() => act({ type: "planStop", plan: plan.id })}>Cancel</button>}</div>
  );
  return (
    <div className={`theplan ${ready ? "asks" : ""}`}>
      <header><Face e={faceOf(c, plan.by)} size={44} />
        <div><h2>{plan.goal}</h2><p>{ready ? `${name}’s plan. Nothing starts before your yes.` : `${name}’s plan, ${plan.endedAt ? "finished or replaced" : "approved"} ${when(c, plan.endedAt ?? plan.approvedAt ?? plan.at)}`}</p></div>
        {approved && <div className="far">{p.all > 0 && <><b>{p.done} of {p.all} done</b><span className="gauge" aria-hidden="true"><i style={{ width: `${(p.done / p.all) * 100}%` }} /></span></>}{p.routines > 0 && <small>{p.routines} {p.routines === 1 ? "repeats" : "repeat"}</small>}</div>}
        {onClose && <button className="link" aria-expanded={!closed} onClick={onClose}>{closed ? "Show" : "Hide"}</button>}
      </header>
      {plan.error && <p className="banner" role="alert">{plan.error} {live && ready && <button className="link" onClick={() => act({ type: "planAgain", plan: plan.id })}>Try again</button>}</p>}
      {!closed && <>
        {plan.summary && <p className="summary">{plan.summary}</p>}
        {lines.length > 0 && <div className="planlines" role="table" aria-label="What is in the plan">
          <div role="row" className="head"><span role="columnheader">What and why</span><span role="columnheader">Who</span><span role="columnheader">When</span><span role="columnheader">{ready ? "About" : "How it’s going"}</span><span role="columnheader" aria-label="Change or remove" /></div>
          {lines.map((l) => {
            const s = approved ? lineState(c, plan, l) : undefined;
            const after = lines.find((x) => x.id === l.after);
            const cost = lineCost(c, l);
            const routine = l.repeats ? c.jobs.find((j) => j.id === l.job)?.schedule : undefined;
            const again = live && s && !plan.endedAt && ["later", "blocked", "problem", "failed", "stopped"].includes(s.is);
            return (
              <div role="row" key={l.id} className={s?.is}>
                <span role="cell" className="what"><b>{l.title}</b><small>{l.why}</small>{l.problem && s?.is === "problem" && <small className="bad">{l.problem}</small>}
                  <details><summary>What {nameOf(c, l.employee)} is asked</summary><p>{l.brief}</p>{!l.job && ready && <p className="soft">This is new for {nameOf(c, l.employee)}. Your yes adds it to their jobs.</p>}</details></span>
                <span role="cell" className="who"><Face e={faceOf(c, l.employee)} size={28} />{nameOf(c, l.employee)}</span>
                <span role="cell" className="when"><b className={l.repeats ? "again" : ""}>{l.repeats ? "Repeats" : "Once"}</b><small>{l.repeats ? `${daysText(l.days)}, ${l.time}` : after ? `${dayText(l.day)}, after “${after.title}”` : ready && moment(c.timezone, l.day, l.time) <= now ? "Right after your yes" : `${dayText(l.day)}, ${l.time}`}{ready && routine?.on && `. Replaces ${daysText(routine.days)}, ${routine.time}`}</small></span>
                <span role="cell" className="how">{s ? s.run ? <button className={`state ${s.is}`} onClick={() => open(s.is === "asks" ? `inbox/${s.run!.id}` : `work/${s.run!.id}`)}>{s.is === "done" && <Icon name="check" size={15} />}{STATE[s.is]}</button>
                    : s.is === "routine" ? <button className="state" onClick={() => open("routines")}>Repeats</button>
                      : <span className={`state ${s.is}`}>{s.is === "later" ? (s.after ? "Waits" : dayText(l.day) === "Today" ? `At ${l.time}` : dayText(l.day)) : STATE[s.is]}</span>
                  : <span title={cost.guess ? "A guess, because nobody did this before" : "What it cost the last times"}>{usd(cost.usd)}{l.repeats && l.days.length > 1 ? <small>{l.days.length} times a week</small> : null}</span>}
                  {s?.is === "blocked" && <small>“{s.after!.title}” didn’t work out</small>}</span>
                <span role="cell" className="tools">{live && ready && <><button className="icon plain" title="Change" aria-label={`Change “${l.title}”`} onClick={() => setEdit(l)}><Icon name="pencil" size={16} /></button><button className="icon plain" title="Remove" aria-label={`Remove “${l.title}”`} onClick={() => act({ type: "planRemove", plan: plan.id, line: l.id })}><Icon name="trash" size={16} /></button></>}
                  {again && <button className="link" onClick={() => act({ type: "planStart", plan: plan.id, line: l.id })}>{s!.is === "failed" || s!.is === "stopped" ? "Try again" : "Start now"}</button>}
                  {live && s && !plan.endedAt && ["later", "blocked", "problem"].includes(s.is) && <button className="icon plain" title="Remove" aria-label={`Remove “${l.title}”`} onClick={() => act({ type: "planRemove", plan: plan.id, line: l.id })}><Icon name="trash" size={16} /></button>}</span>
              </div>
            );
          })}
        </div>}
        {live && ready && gone.length > 0 && <p className="soft">You removed {gone.map((l, i) => <span key={l.id}>{i > 0 && ", "}“{l.title}” <button className="link" onClick={() => act({ type: "planRemove", plan: plan.id, line: l.id, back: true })}>Bring back</button></span>)}</p>}
        {ready && live && <>
          {lines.length > 0 && <div className="decide"><button className="btn main big" disabled={fails} onClick={() => act({ type: "planApprove", plan: plan.id })}>Approve the plan</button>
            <p>{[lines.some((l) => !l.repeats) && "What happens once starts on its day.", lines.some((l) => l.repeats) && "What repeats becomes a routine."].filter(Boolean).join(" ")} About {usd(planCost(c, plan))} in the next seven days.{lost > 0 && ` It replaces the current plan, so ${lost === 1 ? "one thing there that hasn’t started won’t start" : `${lost} things there that haven’t started won’t start`}.`}{fails && " Someone in it left the team, so change that line first."}</p></div>}
          <Talk plan={plan} />
        </>}
        {approved && plan.talk.length > 0 && <details className="older"><summary>What you and {name} said</summary><Said plan={plan} /></details>}
        {approved && live && !plan.endedAt && p.left > 0 && <button className="link end" onClick={() => act({ type: "planEnd", plan: plan.id })}>End this plan, so the rest won’t start</button>}
      </>}
      {edit && <LineForm plan={plan} line={edit} onClose={() => setEdit(undefined)} />}
    </div>
  );
}

function Said({ plan }: { plan: Plan }) {
  const { c } = useOffice();
  return <ol className="chat">{plan.talk.map((t, i) => <li key={i} className={t.by}><b>{t.by === "you" ? "You" : nameOf(c, plan.by)}</b><p>{t.text}</p></li>)}</ol>;
}
/** The person and the leader talk about the plan here, for as many rounds as they like. */
function Talk({ plan }: { plan: Plan }) {
  const { c, act } = useOffice();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const name = nameOf(c, plan.by);
  return (
    <div className="talk">
      <Said plan={plan} />
      <form className="composer" onSubmit={async (e) => { e.preventDefault(); setBusy(true); if (await act({ type: "planTalk", plan: plan.id, text })) setText(""); setBusy(false); }}>
        <Write required rows={2} value={text} onText={setText} aria-label={`Talk with ${name} about the plan`} placeholder={plan.lines.length ? `Ask ${name} why, or say what should change. For example: less writing, more about customers who left` : `Answer ${name}`} />
        <div className="tools"><button className="btn" disabled={busy || !text.trim()}>Send to {name}</button><button type="button" className="btn quiet" onClick={() => act({ type: "planDrop", plan: plan.id })}>Drop this plan</button></div>
      </form>
    </div>
  );
}

function LineForm({ plan, line, onClose }: { plan: Plan; line: PlanLine; onClose: () => void }) {
  const { c, act, now } = useOffice();
  const [l, set] = useState(line);
  const today = clock(c.timezone, now).day;
  const people = below(c, plan.by).map((id) => faceOf(c, id)!).filter(Boolean) as Employee[];
  useEffect(() => { if (!l.repeats && l.day < today) set({ ...l, day: today }); }, [l, today]);
  const day = (n: number) => set({ ...l, days: l.days.includes(n) ? l.days.filter((x) => x !== n) : [...l.days, n].sort() });
  return (
    <Dialog title="Change this part of the plan" onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "planLine", plan: plan.id, line: l })) onClose(); }}>
        <Field label="What"><input required maxLength={120} value={l.title} onChange={(e) => set({ ...l, title: e.target.value })} /></Field>
        <Field label="Who"><select value={l.employee} onChange={(e) => set({ ...l, employee: e.target.value })}>{!people.some((e) => e.id === l.employee) && <option value={l.employee}>Choose someone</option>}{people.map((e) => <option key={e.id} value={e.id}>{e.name}, {e.role}</option>)}</select></Field>
        <Field label={`What ${nameOf(c, l.employee)} is asked`}><Write required rows={6} value={l.brief} onText={(brief) => set({ ...l, brief })} /></Field>
        <fieldset className="routine"><legend>When</legend>
          <div className="row"><button type="button" className="chip" aria-pressed={!l.repeats} onClick={() => set({ ...l, repeats: false })}>Once</button><button type="button" className="chip" aria-pressed={l.repeats} onClick={() => set({ ...l, repeats: true, days: l.days.length ? l.days : [1] })}>Every week</button></div>
          <div className="row">{l.repeats ? [1, 2, 3, 4, 5, 6, 0].map((n) => <button type="button" key={n} className="chip" aria-pressed={l.days.includes(n)} onClick={() => day(n)}>{DAYS[n]}</button>)
            : <input type="date" required aria-label="Day" min={today} max={dayAfter(today, 60)} value={l.day} onChange={(e) => set({ ...l, day: e.target.value })} />}
            <input type="time" required aria-label="Time" value={l.time} onChange={(e) => set({ ...l, time: e.target.value })} /></div></fieldset>
        <div className="row"><button className="btn main" disabled={l.repeats && !l.days.length}>Save</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
      </form>
    </Dialog>
  );
}
