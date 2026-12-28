// What waits for the person, and what is there to read. Each piece of work is its own item.
import { useState } from "react";
import { headline, inbox, type Rule, type Run } from "../../shared/model.ts";
import { useOffice } from "./api.ts";
import { RuleEditor } from "./editors.tsx";
import { Icon, nameOf, team, Text, when, Who } from "./parts.tsx";
import { EmailMe } from "./email.tsx";
import { Answer, Checked, startedBy, waitingFor } from "./run.tsx";

type Handled = { id: string; did: string; what: string; run?: Run };

export function Inbox({ id }: { id?: string }) {
  const { c, open, act, live } = useOffice();
  // What was just answered stays on the screen, so the next item never takes its place by itself.
  const [handled, setHandled] = useState<Handled>();
  const waiting = inbox(c);
  const reports = c.runs.filter((r) => r.kind === "job" && r.status === "done").slice(0, 30);
  const unread = reports.filter((r) => r.unread).length;
  const done = handled && (!id || handled.id === id) ? handled : undefined;
  const item = done ? undefined : id ? waiting.find((i) => i.id === id) : waiting[0];
  const report = done || item ? undefined : reports.find((r) => r.id === id) ?? (waiting.length ? undefined : reports[0]);
  const shown = done?.id ?? item?.id ?? report?.id;
  if (!waiting.length && !reports.length && !done) return <div className="empty"><h2>Nothing here yet</h2><p>Questions, work that needs your yes, and finished reports appear here.</p><button className="btn" onClick={() => open("board")}>See what everyone is doing</button></div>;
  const go = (to: string) => {
    setHandled(undefined);
    open(`inbox/${to}`);
    if (live && c.runs.find((r) => r.id === to)?.unread) act({ type: "read", run: to });
  };
  const next = waiting.find((i) => i.id !== done?.id);
  return (
    <div className="inbox">
      <nav aria-label="Inbox">
        <h3>Needs you <span>{waiting.length}</span></h3>
        {waiting.map((i) => (
          <button key={i.id} aria-current={i.id === shown} onClick={() => go(i.id)}>
            <Who c={c} id={i.run?.employee ?? i.rule!.by} size={34} />
            <span><b>{i.run ? headline(i.run) : i.rule!.text}</b><small>{i.run ? waitingFor(c, i.run) : `${nameOf(c, i.rule!.by)} suggests this rule`}</small></span>
          </button>
        ))}
        {!waiting.length && <p className="soft">Nothing waits for your answer.</p>}
        {reports.length > 0 && <h3>To read {unread > 0 && <span>{unread} new</span>}{live && unread > 1 && <button className="link" onClick={() => act({ type: "read", run: "all" })}>Mark all as read</button>}</h3>}
        {reports.map((r) => (
          <button key={r.id} className={r.unread ? "new" : "old"} aria-current={r.id === shown} onClick={() => go(r.id)}>
            <Who c={c} id={r.employee} size={34} />
            <span><b>{headline(r)}</b><small>{r.unread ? "New. " : ""}{nameOf(c, r.employee)}, {when(c, r.finishedAt!)}</small></span>
          </button>
        ))}
      </nav>
      <section>
        {done ? <Done key={done.id} handled={done} left={waiting.filter((i) => i.id !== done.id).length} onNext={next && (() => go(next.id))} />
          : item ? item.run ? <NeedsYou key={item.id} run={item.run} onDone={(did) => setHandled({ id: item.id, did, what: headline(item.run!), run: item.run })} />
            : <Proposal key={item.id} rule={item.rule!} onDone={(did) => setHandled({ id: item.id, did, what: item.rule!.text })} />
            : report ? <Report key={report.id} run={report} />
              : <p className="soft">This item was already answered. Choose another one from the list.</p>}
      </section>
    </div>
  );
}

function Done({ handled, left, onNext }: { handled: Handled; left: number; onNext?: () => void }) {
  const { c, act, open } = useOffice();
  const { did, what, run } = handled;
  const job = run && c.jobs.find((j) => j.id === run.job);
  return (
    <div className="handled" role="status">
      <span className="tickmark"><Icon name="check" size={30} /></span>
      <h2>{did}</h2>
      <p>{what}</p>
      {did === "Approved" && job && (job.autonomy === "auto"
        ? <p className="soft">“{job.title}” won’t ask for your yes anymore.</p>
        : run.waiting?.kind === "review" && <p className="soft">Don’t need to approve this kind of work? <button className="link" onClick={() => act({ type: "saveJob", job: { ...job, autonomy: "auto" } })}>Stop asking me for “{job.title}”</button></p>)}
      <div className="row">{onNext ? <button className="btn main" onClick={onNext}>Next, {left} left</button> : <button className="btn" onClick={() => open("board")}>That was the last one. Go to the board</button>}</div>
    </div>
  );
}

function About({ run }: { run: Run }) {
  const { c, open } = useOffice();
  return <p className="soft">{run.title}, by {nameOf(c, run.employee)}. {startedBy(c, run)}, {when(c, run.createdAt)}. <button className="link" onClick={() => open(`work/${run.id}`)}>See how it was done</button></p>;
}

function NeedsYou({ run, onDone }: { run: Run; onDone: (did: string) => void }) {
  const { c } = useOffice();
  return (
    <>
      <h2>{waitingFor(c, run)}</h2>
      <About run={run} />
      {run.request && !run.trigger.wrapUp && <details><summary>What was asked</summary><blockquote><Text>{run.request}</Text></blockquote></details>}
      {run.waiting!.text && <div className="question"><Text>{run.waiting!.text}</Text></div>}
      {run.waiting!.kind === "human" && <Text>{run.instructions}</Text>}
      {/* With something to read, the buttons stay in view while you scroll. */}
      {run.draft ? <><Checked run={run} /><div className="stick"><Answer run={run} onDone={onDone} /></div><article className="paper"><Text>{run.draft}</Text></article>{run.waiting!.kind !== "question" && <div className="row"><EmailMe run={run} /></div>}</> : <Answer run={run} onDone={onDone} />}
    </>
  );
}

function Report({ run }: { run: Run }) {
  const { act, live } = useOffice();
  return (
    <>
      <About run={run} />
      <Checked run={run} />
      <div className="row"><EmailMe run={run} />{live && run.unread && <button className="btn" onClick={() => act({ type: "read", run: run.id })}>Mark as read</button>}</div>
      <article className="paper"><Text>{run.result ?? ""}</Text></article>
    </>
  );
}

function Proposal({ rule, onDone }: { rule: Rule; onDone: (did: string) => void }) {
  const { c, act, open, live } = useOffice();
  const [r, set] = useState({ text: rule.text, appliesTo: rule.appliesTo });
  const [editing, setEditing] = useState(false);
  const post = c.posts.find((p) => p.id === rule.post);
  const decide = async (status: string) => { if (await act({ type: "saveRule", number: rule.number, ...r, status })) onDone(status === "active" ? `Rule ${rule.number} is in the rulebook` : "You declined this rule"); };
  return (
    <>
      <h2>{nameOf(c, rule.by)} suggests a new rule</h2>
      <div className="bigrule"><b>{rule.number}</b><div><p>{r.text}</p><small>For {team(c, r.appliesTo).toLowerCase() === "everyone" ? "everyone" : team(c, r.appliesTo)}</small></div></div>
      {post && <button className="link" onClick={() => open(`forum/${post.id}`)}>See the message it came from</button>}
      {editing && <RuleEditor rule={{ ...rule, ...r }} employees={c.employees} onClose={() => setEditing(false)} onSave={(v) => { set(v); setEditing(false); }} />}
      {live && !editing && <div className="row answer"><button className="btn main" onClick={() => decide("active")}>Approve this rule</button><button className="btn" onClick={() => setEditing(true)}>Edit it first</button><button className="btn quiet" onClick={() => decide("declined")}>No, thanks</button></div>}
    </>
  );
}
