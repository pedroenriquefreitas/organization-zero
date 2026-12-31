// What waits for the person, and what is there to read. Each piece of work is its own item.
import { listed, tr } from "../../shared/language.ts";
import { useState } from "react";
import { askedFor, askerOf, forColleague, headline, inbox, isResult, needs, partsOf, type Company, type Rule, type Run } from "../../shared/model.ts";
import { useOffice } from "./api.ts";
import { RuleEditor } from "./editors.tsx";
import { Icon, nameOf, team, Text, when, Who } from "./parts.tsx";
import { before, closes, linesOf, lineState, teamBehind } from "../../shared/plan.ts";
import { Gaps, Paper, Take, Team } from "./paper.tsx";
import { PlanView } from "./plan.tsx";
import { Answer, AskFor, Change, Checked, Facts, waitingFor } from "./run.tsx";

type Handled = { id: string; did: string; what: string; run?: Run };

export function Inbox({ id }: { id?: string }) {
  const { c, open, act } = useOffice();
  // What was just answered stays on the screen, so the next item never takes its place by itself.
  const [handled, setHandled] = useState<Handled>();
  const waiting = inbox(c);
  const reports = c.runs.filter((r) => isResult(c, r)).slice(0, 30);
  const unread = reports.filter((r) => r.unread).length;
  const done = handled && (!id || handled.id === id) ? handled : undefined;
  const item = done ? undefined : id ? waiting.find((i) => i.id === id) : waiting[0];
  const report = done || item ? undefined : reports.find((r) => r.id === id) ?? (waiting.length ? undefined : reports[0]);
  const shown = done?.id ?? item?.id ?? report?.id;
  if (!waiting.length && !reports.length && !done) return <div className="empty"><h2>{tr`Nothing here yet`}</h2><p>{tr`Questions, work that needs your yes, and finished reports appear here.`}</p><button className="btn" onClick={() => open("board")}>{tr`See what everyone is doing`}</button></div>;
  const go = (to: string) => {
    setHandled(undefined);
    open(`inbox/${to}`);
    if (c.runs.find((r) => r.id === to)?.unread) act({ type: "read", run: to });
  };
  const next = waiting.find((i) => i.id !== done?.id);
  return (
    <div className="inbox">
      <nav aria-label={tr`Inbox`}>
        <h3>{tr`Needs you`} <span>{waiting.length}</span></h3>
        {waiting.map((i) => (
          <button key={i.id} aria-current={i.id === shown} onClick={() => go(i.id)}>
            <Who c={c} id={i.run?.employee ?? i.plan?.by ?? i.rule!.by} size={34} />
            <span><b>{i.run ? headline(i.run) : i.plan ? tr(i.plan.goal) : i.rule!.text}</b><small>{i.run ? waitingFor(c, i.run) : i.plan ? i.plan.lines.length ? tr`${nameOf(c, i.plan.by)}’s plan needs your yes` : i.plan.error ? tr`${nameOf(c, i.plan.by)} couldn’t write the plan` : tr`${nameOf(c, i.plan.by)} has a question about the plan` : tr`${nameOf(c, i.rule!.by)} suggests this rule`}</small></span>
          </button>
        ))}
        {!waiting.length && <p className="soft">{tr`Nothing waits for your answer.`}</p>}
        {reports.length > 0 && <h3>{tr`To read`} {unread > 0 && <span>{tr`${unread} new`}</span>}{unread > 1 && <button className="link" onClick={() => act({ type: "read", run: "all" })}>{tr`Mark all as read`}</button>}</h3>}
        {reports.map((r) => (
          <button key={r.id} className={r.unread ? "new" : "old"} aria-current={r.id === shown} onClick={() => go(r.id)}>
            <Who c={c} id={r.employee} size={34} />
            <span><b>{headline(r)}</b><small>{r.unread ? tr`New. ` : ""}{nameOf(c, r.employee)}{r.status === "failed" ? tr` couldn’t finish` : ""}, {when(c, r.finishedAt!)}</small></span>
          </button>
        ))}
      </nav>
      <section>
        {done ? <Done key={done.id} handled={done} left={waiting.filter((i) => i.id !== done.id).length} onNext={next && (() => go(next.id))} />
          : item ? item.run ? <NeedsYou key={item.id} run={item.run} onDone={(did) => setHandled({ id: item.id, did, what: headline(item.run!), run: item.run })} />
            : item.plan ? <PlanView key={item.id} plan={item.plan} />
            : <Proposal key={item.id} rule={item.rule!} onDone={(did) => setHandled({ id: item.id, did, what: item.rule!.text })} />
            : report ? <Report key={report.id} run={report} onDone={(did) => setHandled({ id: report.id, did, what: headline(report), run: report })} />
              : <p className="soft">{tr`This item was already answered. Choose another one from the list.`}</p>}
      </section>
    </div>
  );
}

function Done({ handled, left, onNext }: { handled: Handled; left: number; onNext?: () => void }) {
  const { c, act, open } = useOffice();
  const { did, what } = handled;
  // The person may have changed the text while approving it.
  const run = c.runs.find((r) => r.id === handled.run?.id);
  const ready = did === "Approved" && run?.status === "done" ? run : undefined;
  const job = run && c.jobs.find((j) => j.id === run.job);
  return (
    <div className="handled" role="status">
      <span className="tickmark"><Icon name="check" size={30} /></span>
      <h2>{did}</h2>
      <p>{what}</p>
      {ready && <><p>{ready.published ? (ready.published.live ? tr`It’s yours to use now.` : tr`It’s on your blog as a draft. Only you can see it until you publish it there.`) : tr`It’s yours to use now. Nobody has posted or sent it.`}</p><div className="row"><Take run={ready} /></div></>}
      {did === "Approved" && job && !run.trigger.wrapUp && (job.autonomy === "auto"
        ? <p className="soft">{tr`“${job.title}” won’t ask for your yes anymore.`}</p>
        : handled.run?.waiting?.kind === "review" && <p className="soft">{tr`Don’t need to approve this kind of work?`} <button className="link" onClick={() => act({ type: "saveJob", job: { ...job, autonomy: "auto" } })}>{tr`Stop asking me for “${job.title}”`}</button></p>)}
      <div className="row">{onNext ? <button className="btn main" onClick={onNext}>{tr`Next, ${left} left`}</button> : <button className="btn" onClick={() => open("board")}>{tr`That was the last one. Go to the board`}</button>}</div>
      {ready && <><Gaps run={ready} /><Paper run={ready} /></>}
    </div>
  );
}

const list = (names: string[]) => listed(names);

function About({ run }: { run: Run }) {
  const { c, open } = useOffice();
  // The others who had a part in it. Their versions are on the board.
  const others = teamBehind(c, run).filter((h) => h.id !== run.employee).map((h) => nameOf(c, h.id));
  return <p className="soft">{tr`By ${nameOf(c, run.employee)}${others.length > 0 && tr`, with ${list(others)}`}, ${when(c, run.finishedAt ?? run.waiting?.at ?? run.createdAt)}.`} <button className="link" onClick={() => open(`work/${run.id}`)}>{tr`See how it was done`}</button></p>;
}

/** Where work goes that isn't for the person: back to who asked, or on to the next part of the plan. */
function goesTo(c: Company, run: Run) {
  const { plan, line, employee } = askedFor(c, run).trigger;
  if (!plan) return tr`It goes back to ${nameOf(c, employee)}, who finishes the work with it.`;
  const next = (c.plans.find((p) => p.id === plan)?.lines ?? []).filter((l) => !l.removed && needs(l).includes(line!)).map((l) => nameOf(c, l.employee));
  return tr`It goes on to ${listed([...new Set(next)])}, for the next part of the plan.`;
}
/** Who wanted this, and in which words. */
function Asked({ run }: { run: Run }) {
  const { c } = useOffice();
  const mine = askedFor(c, run), { trigger, request, title } = mine;
  const name = nameOf(c, mine.employee);
  return <div><dt>{trigger.by === "schedule" ? tr`Why now` : trigger.plan ? tr`${nameOf(c, askerOf(c, mine))} asked ${name}, from the plan` : trigger.by === "you" ? tr`You asked ${name}` : tr`${nameOf(c, trigger.employee)} asked ${name}`}</dt>
    <dd>{trigger.by === "schedule" ? tr`It’s the routine “${title}”.` : request && request !== title ? <Long text={request} /> : title}</dd></div>;
}
function Long({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const long = text.length > 260;
  return <><Text>{long && !all ? `${text.slice(0, 220).replace(/\s\S*$/, "")}…` : text}</Text>{long && <button className="link" onClick={() => setAll(!all)}>{all ? tr`Show less` : tr`Show all of it`}</button>}</>;
}

/** Who did what to the version that is about to be approved. */
function madeBy(c: Company, run: Run) {
  const parts = partsOf(c, run).filter((r) => r.status === "done" || r.id === run.id), behind = teamBehind(c, run).flatMap((h) => (h.run ? [h.id] : []));
  const checkers = [...new Set([...parts.filter((r) => r.trigger.wrapUp).map((r) => r.employee), ...(run.review ? [run.review.by] : [])])];
  const makers = [...new Set([...parts.map((r) => r.employee), ...behind])].filter((id) => !checkers.includes(id));
  return `${makers.length ? tr`made by ${list(makers.map((id) => nameOf(c, id)))}` : tr`made by ${nameOf(c, run.employee)}`}${makers.length && checkers.length ? tr` and checked by ${list(checkers.map((id) => nameOf(c, id)))}` : ""}`;
}

function NeedsYou({ run, onDone }: { run: Run; onDone: (did: string) => void }) {
  const { c, open } = useOffice();
  const kind = run.waiting!.kind, name = nameOf(c, run.employee);
  return (
    <>
      <h2>{kind === "review" ? <>{tr`Is “${headline(run)}” good to use?`}</> : waitingFor(c, run)}</h2>
      <dl className="ask">
        <Asked run={run} />
        {kind === "review" && <><div><dt>{tr`What you approve`}</dt><dd>{tr`The text below, ${madeBy(c, run)}.`} <button className="link" onClick={() => open(`work/${run.id}`)}>{tr`See how it was done`}</button></dd></div>
          <div><dt>{tr`After your yes`}</dt><dd>{tr`${forColleague(c, run) ? goesTo(c, run) : tr`It’s marked as finished, and you can copy it or email it to yourself.`} The app doesn’t post it or send it to anyone.`}</dd></div></>}
        {kind === "check" && <div><dt>{tr`After your yes`}</dt><dd>{tr`${name} goes on from here and finishes the work.`}</dd></div>}
        {(kind === "prepare" || kind === "human") && <div><dt>{tr`What to do`}</dt><dd>{tr`You do the final part yourself. Then add your text, or say what you did.`}</dd></div>}
      </dl>
      {run.waiting!.text && <div className="question"><Text>{run.waiting!.text}</Text></div>}
      {kind === "human" && <Text>{run.instructions}</Text>}
      {/* With something to read, the buttons stay in view while you scroll. */}
      {run.draft ? <><Checked run={run} /><Facts run={run} /><div className="stick"><Answer run={run} onDone={onDone} /></div><Paper run={run} onDone={onDone} />{kind !== "question" && <div className="row"><Take run={run} /></div>}<Team run={run} /></> : <Answer run={run} onDone={onDone} />}
    </>
  );
}

function Report({ run, onDone }: { run: Run; onDone: (did: string) => void }) {
  const { c, act, open } = useOffice();
  const [changing, setChanging] = useState(false);
  const failed = partsOf(c, run).filter((r) => r.status === "failed" && r.id !== run.id);
  const plan = c.plans.find((p) => p.id === run.trigger.plan && p.status === "approved"), line = plan && linesOf(plan).find((l) => l.id === run.trigger.line);
  // The result came without these parts.
  const lost = plan && line ? before(plan, line).filter((l) => lineState(c, plan, l).is === "failed") : [];
  const others = run.status === "failed" ? partsOf(c, run).filter((r) => r.status === "done" && r.result) : [];
  return (
    <>
      <About run={run} />
      {run.status === "failed" && <div className="needs bad"><h3>{tr`${nameOf(c, run.employee)} couldn’t finish`}</h3><p>{run.error}</p>
        {others.length > 0 && <p>{tr`What was done until then:`} {others.map((r) => <button key={r.id} className="link" onClick={() => open(`work/${r.id}`)}>{headline(r)}</button>)}</p>}</div>}
      {run.status === "done" && failed.map((r) => <p key={r.id} className="soft">{tr`${nameOf(c, r.employee)} couldn’t finish “${r.title}”, so that part is missing.`} <button className="link" onClick={() => open(`work/${r.id}`)}>{tr`See why`}</button></p>)}
      {run.status === "done" && lost.map((l) => <p key={l.id} className="soft">{tr`${nameOf(c, l.employee)} couldn’t finish “${l.title}”, so this was made without it.`} <button className="link" onClick={() => open("board")}>{tr`Try that part again`}</button></p>)}
      <Checked run={run} /><Facts run={run} /><Gaps run={run} />
      {changing ? <Change run={run} onDone={onDone} onBack={() => setChanging(false)} /> : <div className="row"><Take run={run} />{run.status === "done" && !run.published && <button className="btn" onClick={() => setChanging(true)}><AskFor run={run} /></button>}{run.unread && <button className="btn" onClick={() => act({ type: "read", run: run.id })}>{tr`Mark as read`}</button>}
        {line && closes(plan!, line) && run.status === "done" && <button className="btn quiet" title={tr`${nameOf(c, run.employee)} writes a new version from what the team already found. Nobody searches again.`} onClick={() => act({ type: "planStart", plan: plan!.id, line: line.id })}>{tr`Write it again`}</button>}</div>}
      <Paper run={run} onDone={onDone} />
      <Team run={run} />
    </>
  );
}

function Proposal({ rule, onDone }: { rule: Rule; onDone: (did: string) => void }) {
  const { c, act, open } = useOffice();
  const [r, set] = useState({ text: rule.text, appliesTo: rule.appliesTo });
  const [editing, setEditing] = useState(false);
  const post = c.posts.find((p) => p.id === rule.post);
  const decide = async (status: string) => { if (await act({ type: "saveRule", number: rule.number, ...r, status })) onDone(status === "active" ? tr`Rule ${rule.number} is in the rulebook` : tr`You declined this rule`); };
  return (
    <>
      <h2>{tr`${nameOf(c, rule.by)} suggests a new rule`}</h2>
      <div className="bigrule"><b>{rule.number}</b><div><p>{r.text}</p><small>{tr`For ${r.appliesTo === "everyone" ? tr`everyone` : team(c, r.appliesTo)}`}</small></div></div>
      {post && <button className="link" onClick={() => open(`forum/${post.id}`)}>{tr`See the message it came from`}</button>}
      {editing && <RuleEditor rule={{ ...rule, ...r }} employees={c.employees} onClose={() => setEditing(false)} onSave={(v) => { set(v); setEditing(false); }} />}
      {!editing && <div className="row answer"><button className="btn main" onClick={() => decide("active")}>{tr`Approve this rule`}</button><button className="btn" onClick={() => setEditing(true)}>{tr`Edit it first`}</button><button className="btn quiet" onClick={() => decide("declined")}>{tr`No, thanks`}</button></div>}
    </>
  );
}
