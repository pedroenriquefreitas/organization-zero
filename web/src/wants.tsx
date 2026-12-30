// The person says which results they want, and gets a team that can bring them. Nobody has to think about employees first.
import { tr } from "../../shared/language.ts";
import { useRef, useState, type ReactNode } from "react";
import { settle, type Ai, type Company } from "../../shared/model.ts";
import { withDepartment } from "../../shared/departments.ts";
import { call, stream, useAbout, useOffice } from "./api.ts";
import { toApply, type TeamDraft } from "./apply.ts";
import { Departments, wantsNumbers } from "./departments.tsx";
import { Crew } from "./draft.tsx";
import { Dialog, Field } from "./parts.tsx";
import { Proposing, type SoFar } from "./proposing.tsx";
import { Write } from "./voice.tsx";

export type Proposal = TeamDraft & { about: string; why: string; /** What a new team does first. */ first?: string };
type Setting = { name: string; about: string; language: string; /** The AI that leads the team. */ ai?: Ai; /** The team so far. */ team: TeamDraft & { database?: boolean; connections?: { id: string; name: string }[] } };

/** Asks the app's AI for a team, and shows it while it's being written. */
export function useProposal(setting: Setting, onTeam: (t: Proposal) => void) {
  const [state, set] = useState<{ wants: string; soFar: SoFar }>();
  const [error, setError] = useState("");
  const asking = useRef<AbortController>(null);
  const ask = async (wants: string) => {
    const stop = asking.current = new AbortController();
    setError("");
    set({ wants, soFar: { employees: [], jobs: [], rules: [] } });
    try {
      for await (const x of stream("suggest", { ...setting, wants }, stop.signal)) {
        if (x.error) throw new Error(x.error);
        if (x.soFar) set({ wants, soFar: x.soFar });
        if (x.team) onTeam(x.team);
      }
    } catch (e) { if (!stop.signal.aborted) setError((e as Error).message); }
    set(undefined);
  };
  return { ask, error, busy: state && <Proposing company={setting.name} about={state.wants} changing={setting.team.employees.length > 0} soFar={state.soFar} onCancel={() => asking.current?.abort()} /> };
}

/** The free way: the person talks about the team with their own Claude or ChatGPT, and brings the answer back. */
export function OwnAi({ setting, wants, onTeam, onClose }: { setting: Setting; wants: string; onTeam: (t: Proposal) => void; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [shown, setShown] = useState("");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const attempt = async (what: () => Promise<void>) => { setError(""); try { await what(); } catch (e) { setError((e as Error).message); } };
  const copy = () => attempt(async () => {
    const { prompt } = await call("prompt", { ...setting, wants });
    try { await navigator.clipboard.writeText(prompt); setCopied(true); } catch { setShown(prompt); }
  });
  return (
    <Dialog title={tr`Use your own Claude or ChatGPT`} onClose={onClose}>
      <form className="ownai" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); attempt(async () => { const { team } = await call("paste", { ...setting, text: answer }); onTeam(team); onClose(); }); }}>
        <p>{tr`Talk about your team there as long as you like. It uses your own subscription, so it costs nothing here.`}</p>
        <ol>
          <li><b>{tr`Copy this text and paste it there`}</b>
            <small>{tr`It has what you wrote${setting.team.employees.length > 0 ? tr`, the text about your company, your people, their jobs and your rules` : ""}. It never has your keys or anything from your connected tools.`}</small>
            <div className="row"><button type="button" className="btn main" onClick={copy}>{copied ? tr`Copied` : tr`Copy the text`}</button>
              <a className="btn" href="https://claude.ai/new" target="_blank" rel="noreferrer">{tr`Open Claude`}</a><a className="btn" href="https://chatgpt.com" target="_blank" rel="noreferrer">{tr`Open ChatGPT`}</a></div>
            {shown && <textarea readOnly rows={5} value={shown} aria-label={tr`The text to copy`} onFocus={(e) => e.target.select()} />}</li>
          <li><b>{tr`Answer its questions, and say when the team is good`}</b><small>{tr`Then it writes a block of code. You don’t need to understand it.`}</small></li>
          <li><b>{tr`Copy that block and paste it here`}</b>
            <textarea required rows={5} value={answer} aria-label={tr`The answer from your Claude or ChatGPT`} placeholder={tr`Paste the answer here`} onChange={(e) => setAnswer(e.target.value)} /></li>
        </ol>
        {error && <p className="banner" role="alert">{error}</p>}
        <div className="row"><button className="btn main">{tr`Show me the team`}</button><span className="soft">{tr`Nothing is saved yet.`}</span></div>
      </form>
    </Dialog>
  );
}

/** The big box, with the paid and the free way. */
export function Wants({ value, onText, connected, onAsk, onKey, onOwn, label, placeholder, children }: {
  value: string; onText: (t: string) => void; /** Claude or ChatGPT is connected. */ connected: boolean; onAsk: () => void; /** Shows where to connect one. */ onKey?: () => void; onOwn: () => void; label: string; placeholder: string; children?: ReactNode;
}) {
  return (
    <>
      <Field label={label} hint={tr`Say it or write it, as long as you like. You don’t need to know which employees you need. The app works that out.`}>
        <Write required minLength={10} maxLength={20000} rows={9} value={value} placeholder={placeholder} onText={onText} /></Field>
      <div className="ways">
        <div><button className="btn main big" disabled={!connected && !onKey} onClick={(e) => { if (!connected) { e.preventDefault(); onKey?.(); } else if (e.currentTarget.form!.reportValidity()) { e.preventDefault(); onAsk(); } }}>{tr`Propose a team`}</button>
          <small>{connected ? tr`Usually costs about 5 cents of a dollar, or nothing on a ChatGPT plan.` : tr`Connect Claude or ChatGPT for this. The free way needs nothing.`}</small></div>
        <div><button type="button" className="btn big" onClick={(e) => { if (e.currentTarget.form!.reportValidity()) onOwn(); }}>{tr`Use my own Claude or ChatGPT`}</button><small>{tr`Free with your own account. Takes a few more minutes.`}</small></div>
      </div>
      {children}
    </>
  );
}

/** For a company that exists: from what the person wants to what would change, and only then a yes. */
export function BuildTeam({ connected, onManual, onClose }: { connected: boolean; onManual: () => void; onClose: () => void }) {
  const { c, act } = useOffice();
  const about = useAbout();
  // The team as it was when this opened. The proposal is compared with it.
  const [base] = useState<TeamDraft>(() => teamOf(c));
  const [wants, setWants] = useState("");
  const [more, setMore] = useState("");
  const [d, setD] = useState<Proposal>();
  const [own, setOwn] = useState(false);
  const [saving, setSaving] = useState(false);
  const setting = { name: c.name, about: c.about.trim(), language: c.language, ai: c.leadAi, team: { ...(d ? teamOf(d) : base), database: !!c.database, connections: c.connections.map(({ id, name }) => ({ id, name })) } };
  const got = (t: Proposal) => { setD((old) => ({ ...t, why: t.why || old?.why || "" })); setMore(""); };
  const { ask, busy, error } = useProposal(setting, got);
  const changes = d && toApply(base, d);
  const nothing = changes && !changes.employees.length && !changes.jobs.length && !changes.leaving.length && !changes.endingJobs.length && !changes.rules.length && JSON.stringify(changes.shape) === JSON.stringify(toApply(base, base).shape);
  return (
    <Dialog title={d ? tr`What would change` : tr`What results do you want?`} wide={d || busy ? "full" : true} onClose={onClose}>
      {error && <p className="banner" role="alert">{error}</p>}
      {busy || (!d ? <form onSubmit={(e) => { e.preventDefault(); if (connected) ask(wants); else setOwn(true); }}>
        <Wants value={wants} onText={setWants} connected={connected} onAsk={() => ask(wants)} onOwn={() => setOwn(true)} label={tr`What should ${c.name} get done?`}
          placeholder={tr`For example: I want more people to hear about us. Three good posts a week, an article every month that shows up on Google, and someone watching what competitors do.`} />
        <Departments team={base} onChoose={(x) => {
          const after = withDepartment(base, x), numbers = wantsNumbers(x) && !c.connections.some((k) => k.id === "sec");
          setD({ ...after, ...settle(base, after), about: "", why: numbers ? tr`They work best with “Official company numbers”. It’s free and needs no key: connect it under Connections after you say yes.` : "" });
        }} />
        <button type="button" className="link start" onClick={onManual}>{tr`I know who I need. Let me fill it in myself`}</button>
      </form> : <div className="review">
        {d.why && <p className="lead">{d.why}</p>}
        <Crew d={d} base={base} about={about} tools={{ database: c.database, connections: c.connections }} onChange={setD} />
        <form className="wish" onSubmit={(e) => { e.preventDefault(); ask(more.trim()); }}>
          <Write single required aria-label={tr`What should be different?`} placeholder={tr`Want something different? Say it here`} maxLength={2000} value={more} onText={setMore} />
          <button className="btn" disabled={!connected}>{tr`Change the proposal`}</button></form>
        <div className="row"><button className="btn main big" disabled={nothing || saving} onClick={async () => { setSaving(true); if (await act({ type: "applyTeam", ...changes })) onClose(); setSaving(false); }}>{nothing ? tr`Nothing would change` : tr`Yes, make these changes`}</button>
          <button className="btn big" onClick={() => setD(undefined)}>{tr`Start over`}</button><span className="soft">{tr`Nothing is saved until you say yes.`}</span></div>
      </div>)}
      {own && <OwnAi setting={setting} wants={wants} onTeam={got} onClose={() => setOwn(false)} />}
    </Dialog>
  );
}
const teamOf = (c: Company | TeamDraft): TeamDraft => ({ structure: c.structure, coordinator: c.coordinator, director: c.director, employees: c.employees, jobs: c.jobs,
  rules: c.rules.filter((r) => !("status" in r) || r.status === "active").map(({ text, appliesTo }) => ({ text, appliesTo })) });
