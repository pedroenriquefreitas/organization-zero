// Puts a finished text on the person's blog. It never happens by itself: they see what goes there, and choose a draft or public.
import { tr } from "../../shared/language.ts";
import { useState } from "react";
import { articleOf } from "../../shared/report.ts";
import { workOf, type Run } from "../../shared/model.ts";
import { call, useOffice } from "./api.ts";
import { Choice, Dialog, Field, Icon } from "./parts.tsx";

export function ToBlog({ run }: { run: Run }) {
  const { c } = useOffice();
  const [open, setOpen] = useState(false);
  const blog = c.connections.find((x) => x.kind === "blog");
  if (!blog || run.status !== "done") return null;
  const p = run.published;
  return (
    <>
      {p ? <a className="btn iconed" href={p.url} target="_blank" rel="noreferrer"><Icon name="check" size={16} /> {p.live ? tr`On your blog` : tr`Draft on your blog`}</a>
        : <button className="btn iconed" onClick={() => setOpen(true)}><Icon name="save" size={16} /> {tr`Put it on the blog`}</button>}
      {open && <Publish run={run} at={blog.account ?? tr`your blog`} onClose={() => setOpen(false)} />}
    </>
  );
}

function Publish({ run, at, onClose }: { run: Run; at: string; onClose: () => void }) {
  const first = articleOf(workOf(run).text);
  const [title, setTitle] = useState(first.title), [about, setAbout] = useState(first.about), [how, setHow] = useState("draft");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  return (
    <Dialog title={tr`Put it on the blog`} onClose={onClose}>
      <form onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError("");
        try { await call(`companies/${decodeURIComponent(location.hash.slice(1)).split("/")[0]}/publish`, { run: run.id, title, about, live: how === "live" }); onClose(); } catch (x) { setError((x as Error).message); setBusy(false); }
      }}>
        <Field label={tr`Title`}><input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label={tr`Description`} hint={tr`For search results. Can stay empty.`}><textarea rows={2} maxLength={400} value={about} onChange={(e) => setAbout(e.target.value)} /></Field>
        <Choice label={tr`Who can see it`} value={how} onChange={setHow} options={[["draft", tr`Only you, as a draft`, tr`You look at it on ${at} and publish it there.`], ["live", tr`Everyone, right now`, tr`It appears on ${at} as soon as you press the button.`]]} />
        {workOf(run).text.includes("](visual:") && <p className="soft">{tr`The pictures go along, and the first one goes on top. This needs Chrome, Edge or Brave on this computer.`}</p>}
        {error && <p className="banner" role="alert">{error}</p>}
        <div className="row"><button className="btn main" disabled={busy}>{busy ? tr`Sending` : how === "live" ? tr`Publish it` : tr`Save the draft`}</button><button type="button" className="btn" onClick={onClose}>{tr`Cancel`}</button></div>
      </form>
    </Dialog>
  );
}
