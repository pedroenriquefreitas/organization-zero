// One piece of work: the result, why it is the way it is, and the buttons that send it back to the team.
import { region, tr } from "../../shared/language.ts";
import { useEffect, useState } from "react";
import { AIS, askerOf, costOf, costOfAll, hearsAbout, rootOf, workOf, type Run } from "../../shared/model.ts";
import { useOffice } from "./api.ts";
import { activityText } from "../../shared/log.ts";
import { Face, Icon, LEVELS, Link, nameOf, Text, usd, when } from "./parts.tsx";
import { Paper, Take } from "./paper.tsx";
import { Write } from "./voice.tsx";

export function startedBy(c: ReturnType<typeof useOffice>["c"], run: Run) {
  if (run.kind === "discuss") return tr`From the forum`;
  if (run.trigger.by === "schedule") return tr`Routine`;
  if (run.trigger.plan) return tr`Asked by ${nameOf(c, askerOf(c, run))}, from the plan`;
  if (run.trigger.wrapUp) return tr`Checking the team’s results`;
  if (run.trigger.back) return tr`Sent back by ${nameOf(c, run.trigger.employee)}`;
  return run.trigger.by === "you" ? tr`Asked by you` : tr`Asked by ${nameOf(c, run.trigger.employee)}`;
}

export function Why({ run }: { run: Run }) {
  const { c, open } = useOffice();
  const [shown, show] = useState<number>();
  if (!run.decisions.length) return <p className="soft">{tr`${nameOf(c, run.employee)} didn’t report any decision for this work.`}</p>;
  return (
    <ol className="why">
      {run.decisions.map((d, i) => (
        <li key={i}>
          <h4>{d.what}</h4><p>{d.why}</p>
          {d.rules.length === 0 ? <p className="own">{tr`Its own judgment. No rule decided this.`}</p> : (
            <div className="row">{d.rules.map((n) => (
              <button key={n} className="num" aria-expanded={shown === i * 1000 + n} onClick={() => show(shown === i * 1000 + n ? undefined : i * 1000 + n)}>{tr`Rule ${n}`}</button>
            ))}</div>
          )}
          {d.rules.filter((n) => shown === i * 1000 + n).map((n) => {
            const then = run.rules.find((r) => r.number === n)?.text;
            const today = c.rules.find((r) => r.number === n);
            const changed = today && (today.text !== then || today.status !== "active");
            return (
              <blockquote key={n}><p>{then}</p>
                {changed && <p className="soft">{today.status === "active" ? tr`The rule changed since then. It now says: “${today.text}”` : tr`This rule is no longer in use.`}</p>}
                <button className="link" onClick={() => open(`rules/${n}`)}>{tr`Open or change this rule`}</button>
              </blockquote>
            );
          })}
        </li>
      ))}
    </ol>
  );
}

/** What should be different, before the yes or after it. The coordinator hears it and makes a plan. Without one, it goes back to whoever did the work. */
export function Change({ run, piece, onDone, onBack }: { run: Run; /** Only this numbered part of the result. */ piece?: number; onDone?: (did: string) => void; onBack: () => void }) {
  const { c, act, open } = useOffice();
  const [text, setText] = useState("");
  const [rule, setRule] = useState(false);
  const [sending, setSending] = useState(false);
  const lead = hearsAbout(c, run), name = nameOf(c, lead ?? run.employee);
  const send = async () => {
    setSending(true);
    const ok = await act(lead ? { type: "feedback", run: run.id, text, piece, saveAsRule: rule } : { type: "respond", run: run.id, answer: "change", text, piece, saveAsRule: rule });
    setSending(false);
    if (!ok) return;
    if (!lead) return onDone?.(tr`Sent to ${name}`);
    open("board"); // There the person sees the plan being written.
    scrollTo(0, 0);
  };
  return (
    <form className="answer" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <Write autoFocus rows={3} value={text} onText={(text) => setText(text)} aria-label={tr`What should change`} placeholder={piece ? tr`What should change in this part? The others stay as they are.` : lead ? tr`What should be different, or done again? You don’t have to know who does it.` : tr`What should change?`} />
      <label className="tick"><input type="checkbox" checked={rule} onChange={(e) => setRule(e.target.checked)} />{lead ? tr`Also save this as a rule for everyone, so it doesn’t happen again` : tr`Also save this as a rule for ${name}, so it doesn’t happen again`}</label>
      <div className="row"><button className="btn main" disabled={sending || !text.trim()}>{lead ? tr`Send to ${name}` : tr`Send back to ${name}`}</button><button type="button" className="btn" onClick={onBack}>{tr`Back`}</button></div>
      {lead && <small className="soft">{tr`${name} works out who does what and shows you a plan. Nobody starts before your yes.`}</small>}
    </form>
  );
}
/** Says on the button who will hear it. */
export function AskFor({ run }: { run: Run }) {
  const { c } = useOffice();
  const lead = hearsAbout(c, run);
  return <>{lead ? tr`Give ${nameOf(c, lead)} feedback` : tr`Ask for a change`}</>;
}
export function Answer({ run, onDone }: { run: Run; onDone?: (did: string) => void }) {
  const { c, act } = useOffice();
  const [text, setText] = useState("");
  const [work, setWork] = useState<string>();
  const [changing, setChanging] = useState(false);
  const [rule, setRule] = useState(false);
  const [sending, setSending] = useState(false);
  const w = run.waiting;
  useEffect(() => { setText(""); setWork(undefined); setChanging(false); setRule(false); }, [run.id, w?.at]);
  if (!w) return null;
  const name = nameOf(c, run.employee);
  const send = async (more: { answer?: string; [k: string]: unknown }) => {
    setSending(true);
    const ok = await act({ type: "respond", run: run.id, ...more });
    setSending(false);
    if (ok) onDone?.(more.answer === "stop" ? tr`Stopped` : more.answer === "approve" ? (w.kind === "check" ? tr`${name} is going on` : tr`Approved`) : more.answer === "done" ? tr`Saved` : tr`Sent to ${name}`);
  };
  const stop = <button className="btn quiet" disabled={sending} onClick={() => send({ answer: "stop" })}>{tr`Drop this work`}</button>;

  if (w.kind === "question") return (
    <form className="answer" onSubmit={(e) => { e.preventDefault(); send({ text, saveAsRule: rule }); }}>
      <Write autoFocus rows={3} value={text} onText={(text) => setText(text)} aria-label={tr`Your answer`} placeholder={tr`Your answer`} />
      <label className="tick"><input type="checkbox" checked={rule} onChange={(e) => setRule(e.target.checked)} />{tr`Also save my answer as a rule for ${name}`}</label>
      <div className="row"><button className="btn main" disabled={sending || !text.trim()}>{tr`Send to ${name}`}</button>{stop}</div>
    </form>
  );
  if (w.kind === "prepare" || w.kind === "human") return (
    <form className="answer" onSubmit={(e) => { e.preventDefault(); send({ answer: "done", work: work ?? "" }); }}>
      <Write rows={7} value={work ?? ""} onText={(text) => setWork(text)} aria-label={tr`Your work`} placeholder={tr`Write or paste your work here, or say what you did`} />
      <div className="row"><button className="btn main" disabled={sending || !work?.trim()}>{tr`I’m done`}</button>
        {w.kind === "prepare" && work === undefined && <button type="button" className="btn" onClick={() => setWork(run.draft)}>{tr`Start from what ${name} prepared`}</button>}{stop}</div>
    </form>
  );
  if (changing) return <Change run={run} onDone={onDone} onBack={() => setChanging(false)} />;
  if (work !== undefined) return (
    <form className="answer" onSubmit={(e) => { e.preventDefault(); send({ answer: "approve", work }); }}>
      <Write rows={14} value={work} onText={(text) => setWork(text)} aria-label={tr`Edit the work`} />
      <div className="row"><button className="btn main" disabled={sending || !work.trim()}>{tr`Approve my version`}</button><button type="button" className="btn" onClick={() => setWork(undefined)}>{tr`Back`}</button></div>
    </form>
  );
  return (
    <div className="answer row">
      <button className="btn main" disabled={sending} onClick={() => send({ answer: "approve" })}>{w.kind === "check" ? tr`Looks good, continue` : tr`Approve`}</button>
      <button className="btn" onClick={() => setChanging(true)}><AskFor run={run} /></button>
      <button className="btn" onClick={() => setWork(run.draft)}>{tr`Edit it myself`}</button>
      {stop}
    </div>
  );
}

export const waitingFor = (c: ReturnType<typeof useOffice>["c"], run: Run) => {
  const name = nameOf(c, run.employee);
  return { question: tr`${name} has a question`, check: tr`${name} wants you to look before going on`, review: tr`Ready for your yes`,
    prepare: tr`${name} prepared everything. Your turn`, human: tr`Only you can do this one` }[run.waiting!.kind];
};

const STATUS = { next: tr`Waiting in line`, working: tr`Working`, waiting: tr`Needs you`, done: tr`Done`, failed: tr`Couldn’t finish`, stopped: tr`Stopped by you` };
export const statusOf = (r: Run) => STATUS[r.status];

/** The steps in order, each with the searches and pages that belong to it. */
function Steps({ run }: { run: Run }) {
  const { c } = useOffice();
  const groups: { at: string; who?: string; title: string; inside: Run["activity"] }[] = [];
  for (const a of run.activity) {
    if (a.kind === "step") groups.push({ at: a.at, who: a.who, title: a.text, inside: [] });
    else {
      if (!groups.length) groups.push({ at: run.startedAt ?? run.createdAt, title: tr`Got started`, inside: [] });
      groups.at(-1)!.inside.push(a);
    }
  }
  if (!groups.length) return <p className="soft">{run.autonomy === "human" ? tr`You did this one yourself.` : run.status === "next" ? tr`It hasn’t started yet.` : tr`It did this in one go, without looking anything up.`}</p>;
  const time = (iso: string) => new Date(iso).toLocaleTimeString(region(), { timeZone: c.timezone });
  return (
    <ol className="timeline">
      {groups.map((g, i) => (
        <li key={i} className={run.status === "working" && i === groups.length - 1 ? "now" : ""}>
          <time>{time(g.at)}</time><b>{g.who && `${nameOf(c, g.who)}: `}{g.title}</b>
          {g.inside.length > 0 && <ul>{g.inside.map((a, n) => <li key={n}>{a.kind === "read" ? <>{tr`Read`} <Link url={a.text} /></> : a.kind === "search" ? tr`Searched “${a.text}”` : a.kind === "tool" ? <details><summary>{tr`Looked up ${a.text}`}</summary><code>{a.detail}</code></details> : a.kind === "data" ? <details><summary>{tr`Asked the database: ${a.text}`}</summary><code>{a.detail}</code></details> : a.text}</li>)}</ul>}
        </li>
      ))}
    </ol>
  );
}

function RulesGiven({ run }: { run: Run }) {
  const { open } = useOffice();
  const used = new Set(run.decisions.flatMap((d) => d.rules));
  if (!run.rules.length) return <p className="soft">{tr`It had no rules to follow.`}</p>;
  return <ul className="given">{run.rules.map((r) => (
    <li key={r.number} className={used.has(r.number) ? "used" : ""}><button onClick={() => open(`rules/${r.number}`)}><b>{r.number}</b><span>{r.text}<small>{used.has(r.number) ? tr`Changed a decision` : tr`Read, and didn’t change a decision`}</small></span></button></li>
  ))}</ul>;
}

/** What the coordinator did before the person got the result. */
export function Checked({ run }: { run: Run }) {
  const { c } = useOffice();
  const r = run.review;
  if (!r || run.status === "working") return null;
  const by = nameOf(c, r.by), name = nameOf(c, run.employee);
  return (
    <div className="checked"><Face e={c.employees.find((e) => e.id === r.by)} size={30} />
      <div><b>{r.asked ? tr`${by} checked this and asked for more` : r.edited ? tr`${by} checked this and improved the text` : tr`${by} checked this`}</b>
        {r.note && <p>{r.note}</p>}{r.asked && <details><summary>{tr`What ${by} asked ${name}`}</summary><Text>{r.asked}</Text></details>}</div></div>
  );
}

/** The facts the person will rely on, with the page behind each. So nobody has to look them up a second time. */
export function Facts({ run }: { run: Run }) {
  const { c } = useOffice();
  const all = run.facts ?? [], open = all.filter((f) => f.is === "open"), sure = all.filter((f) => f.is !== "open");
  if (!all.length || run.status === "working") return null;
  return (
    <details className="parts facts"><summary><b>{sure.length > 0 ? tr`${sure.length} ${sure.length === 1 ? tr`fact` : tr`facts`} checked at the source` : tr`Facts to check`}</b><small>{open.length > 0 ? tr`${open.length} for you to settle` : tr`the ones that matter most`}</small></summary>
      <ul>{[...open, ...sure].map((f) => <li key={f.claim}><i className={f.is}>{f.is === "open" ? "?" : <Icon name="check" size={16} />}</i><span>{f.claim} {f.url && <a href={f.url} target="_blank" rel="noreferrer">{new URL(f.url).hostname.replace(/^www\./, "")}</a>}
        {f.is === "open" ? <small>{tr`Nobody could confirm this. ${f.note}`}</small> : f.is === "corrected" && <small>{tr`Corrected before you got it${f.note && tr`. It said: ${f.note}`}`}</small>}</span></li>)}</ul>
      <p className="soft">{tr`Looked up ${when(c, run.finishedAt ?? run.waiting?.at ?? run.createdAt)}. Prices and rules can change after that.`}</p></details>
  );
}

/** The result on one side, and everything that led to it on the other. */
export function RunView({ run, onOpen }: { run: Run; onOpen: (id: string) => void }) {
  const { c, act } = useOffice();
  const e = c.employees.find((x) => x.id === run.employee);
  const work = workOf(run).text;
  const from = c.runs.find((r) => r.id === run.trigger.run);
  const passed = c.runs.filter((r) => r.trigger.run === run.id && r.kind === "job");
  const again = async () => { const r = await act({ type: "again", run: run.id }); if (r) onOpen(r.result); };
  const last = run.activity.at(-1);
  const minutes = run.startedAt && run.finishedAt ? Math.max(1, Math.round((+new Date(run.finishedAt) - +new Date(run.startedAt)) / 60000)) : 0;
  // One click can lead to more work, so its real price is the sum of everything it led to.
  const root = rootOf(c, run);
  const all = c.runs.filter((r) => rootOf(c, r).id === root.id).length;
  return (
    <div className="runview">
      <div className="outcome">
        <p className="byline"><Face e={e} size={34} working={run.status === "working"} /><span><b>{nameOf(c, run.employee)}</b> <span className="soft">{startedBy(c, run)}, {when(c, run.createdAt)}</span></span></p>
        {run.status === "waiting" && <div className="needs"><h3>{waitingFor(c, run)}</h3>
          {run.waiting!.text && <Text>{run.waiting!.text}</Text>}
          {(run.waiting!.kind === "question" || run.waiting!.kind === "human") && <Answer run={run} />}
        </div>}
        {run.status === "working" && <div className="needs calm"><h3 aria-live="polite">{last ? `${last.who ? `${nameOf(c, last.who)}: ` : ""}${activityText(last)}` : tr`${nameOf(c, run.employee)} is getting started`}</h3><p className="soft">{tr`This can take a few minutes. You can close it and come back.`}</p></div>}
        {run.status === "failed" && <div className="needs bad"><h3>{tr`${nameOf(c, run.employee)} couldn’t finish`}</h3><p>{run.error}</p></div>}
        {run.status === "stopped" && <div className="needs calm"><h3>{tr`Stopped by you`}</h3><p className="soft">{run.startedAt ? tr`${run.onPlan && !costOf(run) ? tr`It used your ChatGPT plan` : tr`It had cost about ${usd(costOf(run))}`}. The steps it had taken are still here.` : tr`It hadn’t started, so it cost nothing.`}</p></div>}
        {run.status === "next" && <div className="needs calm"><h3>{tr`Waiting in line`}</h3><p className="soft">{tr`It starts when ${nameOf(c, run.employee)} is free and there’s money left for today.`}</p></div>}
        {work && <Checked run={run} />}
        <Paper run={run} />
        {run.resultBy === "you" && <p className="soft">{tr`You wrote the final version.`}</p>}
        {run.status === "waiting" && !["question", "human"].includes(run.waiting!.kind) && <Answer run={run} />}
        <div className="row">
          {["done", "waiting"].includes(run.status) && <Take run={run} />}
          {run.kind === "job" && ["done", "failed", "stopped"].includes(run.status) && c.jobs.some((j) => j.id === run.job) && <button className="btn" onClick={again}>{tr`Run it again`}</button>}
          {["working", "next"].includes(run.status) && <button className="btn iconed" onClick={() => act({ type: "stop", run: run.id })}><Icon name="stop" size={15} /> {tr`Stop`}</button>}
        </div>
      </div>

      <div className="audit">
        <section><h3>{tr`Steps`}</h3><Steps run={run} /></section>
        {run.kind === "job" && run.autonomy !== "human" && <>
          {["done", "waiting"].includes(run.status) && <section><h3>{tr`Decisions, and why`}</h3><Why run={run} /></section>}
          {run.startedAt || run.rules.length ? <section><h3>{tr`Rules it was given`}</h3><RulesGiven run={run} /></section> : null}
        </>}
        {!!run.knew?.length && <section><h3>{tr`What the team already knew`}</h3><p className="soft">{tr`${nameOf(c, run.employee)} read this first, so nothing is searched twice.`}</p>
          <ul className="knew">{run.knew.map((line, i) => {
            const [text, pages] = line.split(" Pages: ");
            return <li key={i}>{text.replace(/^You,/, `${nameOf(c, run.employee)},`)}{pages?.split(" ").map((u) => <span key={u}> <Link url={u} /></span>)}</li>;
          })}</ul></section>}
        {run.talk.length > 0 && <section><h3>{tr`What you two said`}</h3>{run.talk.map((t, i) => <p key={i} className="said"><b>{t.by === "you" ? tr`You` : nameOf(c, run.employee)}</b> {t.text}</p>)}</section>}
        {(from || passed.length > 0) && <section><h3>{tr`Connected work`}</h3>
          {from && <button className="link" onClick={() => onOpen(from.id)}>{tr`Came from: ${from.title}, ${nameOf(c, from.employee)}`}</button>}
          {passed.map((r) => <button key={r.id} className="link" onClick={() => onOpen(r.id)}>{tr`Led to: ${r.title}, ${nameOf(c, r.employee)}`}</button>)}
        </section>}
        {(run.instructions || run.request) && run.kind === "job" && <details><summary>{tr`What it was told to do`}</summary>
          {run.instructions && <blockquote><Text>{run.instructions}</Text></blockquote>}{run.request && <blockquote><b>{startedBy(c, run)}</b><Text>{run.request}</Text></blockquote>}</details>}
        <p className="soft">{run.kind === "job" ? `${LEVELS[run.autonomy][0]}. ` : ""}{run.offline && !run.data && !run.uses?.length && tr`Worked without the internet. `}{run.went && `${{ quick: tr`It chose a quick look`, focused: tr`It chose a focused search`, deep: tr`It chose to go deep` }[run.went]}. `}{run.onPlan && !costOf(run) ? tr`Used your ChatGPT plan` : <>{tr`Cost ${usd(costOf(run))}${run.ai && tr` on ${AIS[run.ai].name}`}`}</>}{minutes ? tr`, about ${minutes} ${minutes === 1 ? tr`minute` : tr`minutes`}` : ""}.{all > 1 && tr` The whole request, with ${all} pieces of work, cost ${usd(costOfAll(c, root))}.`}</p>
      </div>
    </div>
  );
}
