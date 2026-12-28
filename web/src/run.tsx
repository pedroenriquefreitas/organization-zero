// One piece of work: the result, why it is the way it is, and the buttons that send it back to the team.
import { useEffect, useState } from "react";
import { costOf, type Run } from "../../shared/model.ts";
import { useOffice } from "./api.ts";
import { activityText, Face, LEVELS, Link, nameOf, Text, usd, when } from "./parts.tsx";

export function startedBy(c: ReturnType<typeof useOffice>["c"], run: Run) {
  if (run.kind === "discuss") return "From the forum";
  if (run.trigger.by === "schedule") return "Routine";
  return run.trigger.by === "you" ? "Asked by you" : `Asked by ${nameOf(c, run.trigger.employee)}`;
}

export function Why({ run }: { run: Run }) {
  const { c, open, live } = useOffice();
  const [shown, show] = useState<number>();
  if (!run.decisions.length) return <p className="soft">{nameOf(c, run.employee)} didn’t report any decision for this work.</p>;
  return (
    <ol className="why">
      {run.decisions.map((d, i) => (
        <li key={i}>
          <h4>{d.what}</h4><p>{d.why}</p>
          {d.rules.length === 0 ? <p className="own">Its own judgment. No rule decided this.</p> : (
            <div className="row">{d.rules.map((n) => (
              <button key={n} className="num" aria-expanded={shown === i * 1000 + n} onClick={() => show(shown === i * 1000 + n ? undefined : i * 1000 + n)}>Rule {n}</button>
            ))}</div>
          )}
          {d.rules.filter((n) => shown === i * 1000 + n).map((n) => {
            const then = run.rules.find((r) => r.number === n)?.text;
            const today = c.rules.find((r) => r.number === n);
            const changed = today && (today.text !== then || today.status !== "active");
            return (
              <blockquote key={n}><p>{then}</p>
                {changed && <p className="soft">{today.status === "active" ? `The rule changed since then. It now says: “${today.text}”` : "This rule is no longer in use."}</p>}
                <button className="link" onClick={() => open(`rules/${n}`)}>{live ? "Open or change this rule" : "See it in the rulebook"}</button>
              </blockquote>
            );
          })}
        </li>
      ))}
    </ol>
  );
}

export function Answer({ run, onDone }: { run: Run; onDone?: () => void }) {
  const { c, act, live } = useOffice();
  const [text, setText] = useState("");
  const [work, setWork] = useState<string>();
  const [changing, setChanging] = useState(false);
  const [rule, setRule] = useState(false);
  const [sending, setSending] = useState(false);
  const w = run.waiting;
  useEffect(() => { setText(""); setWork(undefined); setChanging(false); setRule(false); }, [run.id, w?.at]);
  if (!w || !live) return null;
  const name = nameOf(c, run.employee);
  const send = async (more: object) => {
    setSending(true);
    const ok = await act({ type: "respond", run: run.id, ...more });
    setSending(false);
    if (ok) onDone?.();
  };
  const stop = <button className="btn quiet" disabled={sending} onClick={() => send({ answer: "stop" })}>Cancel this work</button>;

  if (w.kind === "question") return (
    <form className="answer" onSubmit={(e) => { e.preventDefault(); send({ text, saveAsRule: rule }); }}>
      <textarea autoFocus rows={3} value={text} onChange={(e) => setText(e.target.value)} aria-label="Your answer" placeholder="Your answer" />
      <label className="tick"><input type="checkbox" checked={rule} onChange={(e) => setRule(e.target.checked)} />Also save my answer as a rule for {name}</label>
      <div className="row"><button className="btn main" disabled={sending || !text.trim()}>Send to {name}</button>{stop}</div>
    </form>
  );
  if (w.kind === "prepare" || w.kind === "human") return (
    <form className="answer" onSubmit={(e) => { e.preventDefault(); send({ answer: "done", work: work ?? "" }); }}>
      <textarea rows={7} value={work ?? ""} onChange={(e) => setWork(e.target.value)} aria-label="Your work" placeholder="Write or paste your work here, or say what you did" />
      <div className="row"><button className="btn main" disabled={sending || !work?.trim()}>I’m done</button>
        {w.kind === "prepare" && work === undefined && <button type="button" className="btn" onClick={() => setWork(run.draft)}>Start from what {name} prepared</button>}{stop}</div>
    </form>
  );
  if (changing) return (
    <form className="answer" onSubmit={(e) => { e.preventDefault(); send({ answer: "change", text, saveAsRule: rule }); }}>
      <textarea autoFocus rows={3} value={text} onChange={(e) => setText(e.target.value)} aria-label="What should change" placeholder="What should change?" />
      <label className="tick"><input type="checkbox" checked={rule} onChange={(e) => setRule(e.target.checked)} />Also save this as a rule for {name}, so it doesn’t happen again</label>
      <div className="row"><button className="btn main" disabled={sending || !text.trim()}>Send back to {name}</button><button type="button" className="btn" onClick={() => setChanging(false)}>Back</button></div>
    </form>
  );
  if (work !== undefined) return (
    <form className="answer" onSubmit={(e) => { e.preventDefault(); send({ answer: "approve", work }); }}>
      <textarea rows={14} value={work} onChange={(e) => setWork(e.target.value)} aria-label="Edit the work" />
      <div className="row"><button className="btn main" disabled={sending || !work.trim()}>Approve my version</button><button type="button" className="btn" onClick={() => setWork(undefined)}>Back</button></div>
    </form>
  );
  return (
    <div className="answer row">
      <button className="btn main" disabled={sending} onClick={() => send({ answer: "approve" })}>{w.kind === "check" ? "Looks good, continue" : "Approve"}</button>
      <button className="btn" onClick={() => setChanging(true)}>Ask for a change</button>
      <button className="btn" onClick={() => setWork(run.draft)}>Edit it myself</button>
      {stop}
    </div>
  );
}

export const waitingFor = (c: ReturnType<typeof useOffice>["c"], run: Run) => {
  const name = nameOf(c, run.employee);
  return { question: `${name} has a question`, check: `${name} wants you to look before going on`, review: `${name} finished and needs your yes`,
    prepare: `${name} prepared everything. Your turn`, human: "Only you can do this one" }[run.waiting!.kind];
};

export function RunView({ run, onOpen }: { run: Run; onOpen: (id: string) => void }) {
  const { c, act, live } = useOffice();
  const e = c.employees.find((x) => x.id === run.employee);
  const work = run.result ?? run.draft;
  const from = c.runs.find((r) => r.id === run.trigger.run);
  const passed = c.runs.filter((r) => r.trigger.run === run.id && r.kind === "job");
  const again = async () => { const r = await act({ type: "again", run: run.id }); if (r) onOpen(r.result); };
  return (
    <div className="runview">
      <p className="byline"><Face e={e} size={34} working={run.status === "working"} /><span><b>{nameOf(c, run.employee)}</b> <span className="soft">{startedBy(c, run)}, {when(c, run.createdAt)}</span></span></p>

      {run.status === "waiting" && <div className="needs"><h3>{waitingFor(c, run)}</h3>
        {run.waiting!.text && <Text>{run.waiting!.text}</Text>}
        {(run.waiting!.kind === "question" || run.waiting!.kind === "human") && <Answer run={run} />}
      </div>}
      {run.status === "working" && <div className="needs calm"><h3 aria-live="polite">{run.activity.length ? activityText(run.activity.at(-1)!) : `${nameOf(c, run.employee)} is working`}</h3><p className="soft">This can take a few minutes. You can close it and come back.</p></div>}
      {run.status === "failed" && <div className="needs bad"><h3>{nameOf(c, run.employee)} couldn’t finish</h3><p>{run.error}</p></div>}
      {run.status === "stopped" && <div className="needs calm"><h3>This work was cancelled</h3></div>}
      {run.status === "next" && <div className="needs calm"><h3>Waiting in line</h3><p className="soft">It starts when {nameOf(c, run.employee)} is free and there’s money left for today.</p></div>}

      {run.request && <details className="request"><summary>What was asked</summary><Text>{run.request}</Text></details>}
      {work && <article className="paper"><Text>{work}</Text></article>}
      {run.resultBy === "you" && <p className="soft">You wrote the final version.</p>}
      {run.status === "waiting" && !["question", "human"].includes(run.waiting!.kind) && <Answer run={run} />}

      {run.kind === "job" && run.autonomy !== "human" && ["done", "waiting"].includes(run.status) && <section><h3>Why it did it this way</h3><Why run={run} /></section>}
      {run.talk.length > 0 && <section><h3>What you two said</h3>{run.talk.map((t, i) => <p key={i} className="said"><b>{t.by === "you" ? "You" : nameOf(c, run.employee)}</b> {t.text}</p>)}</section>}
      {(from || passed.length > 0) && <section><h3>Connected work</h3>
        {from && <button className="link" onClick={() => onOpen(from.id)}>Came from: {from.title}, {nameOf(c, from.employee)}</button>}
        {passed.map((r) => <button key={r.id} className="link" onClick={() => onOpen(r.id)}>Led to: {r.title}, {nameOf(c, r.employee)}</button>)}
      </section>}
      <details><summary>How it was done</summary>
        <p className="soft">{LEVELS[run.autonomy][0]}. Cost {usd(costOf(run))}.</p>
        <ol className="stepsdone">{run.steps.map((s, i) => <li key={i} className={i < run.step ? "ok" : ""}>{s.title}{s.do && <small> Done by the app</small>}</li>)}</ol>
        {run.activity.length > 0 && <ul className="trail">{run.activity.map((a, i) => <li key={i}>{a.kind === "read" ? <>Read <Link url={a.text} /></> : a.kind === "search" ? `Searched “${a.text}”` : a.text}</li>)}</ul>}
      </details>
      {live && <div className="row">
        {run.kind === "job" && ["done", "failed", "stopped"].includes(run.status) && c.jobs.some((j) => j.id === run.job) && <button className="btn" onClick={again}>Run it again</button>}
        {["working", "next"].includes(run.status) && <button className="btn" onClick={() => act({ type: "stop", run: run.id })}>Cancel this work</button>}
      </div>}
    </div>
  );
}
