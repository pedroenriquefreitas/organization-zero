// Sends a report to the person's own address. The first time, it asks where to and how.
import { tr } from "../../shared/language.ts";
import { useState } from "react";
import { canSend, toolName } from "../../shared/connections.ts";
import { headline, plain, workOf, type Company, type Run } from "../../shared/model.ts";
import { call, useOffice } from "./api.ts";
import { Choice, Dialog, Field, Icon } from "./parts.tsx";

const inboxes = (c: Company) => c.connections.filter(canSend);
/** The address and the way still work. */
const isReady = (c: Company) => !!c.me && (c.me.from === "app" || inboxes(c).some((x) => x.id === c.me!.from));
/** The company this page shows. Its id is the first part of the address. */
const here = () => decodeURIComponent(location.hash.slice(1)).split("/")[0];

/** Opens the person's own email program, with the report already in it. These links can't be endless, so a very long report is cut. */
function openApp(to: string, run: Run, c: Company) {
  let text = plain(workOf(run));
  if (encodeURIComponent(text).length > 7000) {
    while (encodeURIComponent(text).length > 6900) text = text.slice(0, -100);
    text += tr`…

[The rest is in the app.]`;
  }
  location.href = `mailto:${encodeURIComponent(to).replace("%40", "@")}?subject=${encodeURIComponent(`${headline(run)} (${c.name})`)}&body=${encodeURIComponent(text)}`;
}

export function EmailMe({ run }: { run: Run }) {
  const { c } = useOffice();
  const [setup, setSetup] = useState(false);
  const [state, setState] = useState<{ busy?: boolean; done?: string; error?: string }>({});
  if (!(run.result ?? run.draft)) return null;
  const send = async (me: Company["me"]) => {
    if (me!.from === "app") { openApp(me!.email, run, c); return setState({ done: tr`Your email app has it. Press send there.` }); }
    setState({ busy: true });
    try { const { to } = await call(`companies/${here()}/me`, { type: "send", run: run.id }); setState({ done: tr`Sent to ${to}` }); } catch (e) { setState({ error: (e as Error).message }); }
  };
  return (
    <>
      <button className="btn iconed" disabled={state.busy} onClick={() => (isReady(c) ? send(c.me) : setSetup(true))}><Icon name="mail" /> {state.busy ? tr`Sending` : tr`Email me this`}</button>
      {state.done && <span role="status" className="sent"><Icon name="check" size={16} /> {state.done}</span>}
      {state.error && <p className="banner" role="alert">{state.error}</p>}
      {setup && <EmailSetup action={tr`Save and send`} onClose={() => setSetup(false)} onSaved={(me) => { setSetup(false); send(me); }} />}
    </>
  );
}

export function EmailSetup({ action, onClose, onSaved }: { action: string; onClose: () => void; onSaved: (me: NonNullable<Company["me"]>) => void }) {
  const { c, open } = useOffice();
  const can = inboxes(c);
  const [email, setEmail] = useState(c.me?.email ?? "");
  const [from, setFrom] = useState(isReady(c) ? c.me!.from : can[0]?.id ?? "app");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title={tr`Where should your reports go?`} onClose={onClose}>
      <form onSubmit={async (e) => {
        e.preventDefault(); e.stopPropagation(); setBusy(true); setError("");
        try { const me = { email: email.trim(), from }; await call(`companies/${here()}/me`, { type: "save", ...me }); onSaved(me); } catch (x) { setError((x as Error).message); setBusy(false); }
      }}>
        <Field label={tr`Your email address`} hint={tr`Reports only ever go to this address, and only when you press the button.`}><input type="email" required autoFocus autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Choice label={tr`How to send them`} value={from} onChange={setFrom} options={[
          ...can.map((x): [string, string, string] => [x.id, tr`From ${toolName(c, x.id)}, in one click`, tr`You connected ${x.account ?? tr`this inbox`} so employees can read it. If you choose this, the app also uses its app password to send you reports. Employees still can’t send anything.`]),
          ["app", tr`With my own email app`, tr`The app opens a new email with the report in it, and you press send.`],
        ]} />
        {!can.length && <p className="soft">{tr`Want it in one click?`} <button type="button" className="link" onClick={() => { onClose(); open("connections"); }}>{tr`Connect an inbox`}</button> {tr`such as Gmail first. It’s free.`}</p>}
        {error && <p className="banner" role="alert">{error}</p>}
        <div className="row"><button className="btn main" disabled={busy}>{action}</button><button type="button" className="btn" onClick={onClose}>{tr`Cancel`}</button></div>
      </form>
    </Dialog>
  );
}

/** The part of Settings that shows where reports go. */
export function YourEmail() {
  const { c } = useOffice();
  const [edit, setEdit] = useState(false);
  const from = c.me && inboxes(c).find((x) => x.id === c.me!.from);
  return (
    <>
      <h3>{tr`Your email`}</h3>
      <p className="soft">{tr`For “Email me this” on every report. The address stays in a file on this computer, and employees don’t see it.`}</p>
      <div className="row">{c.me && <span><b>{c.me.email}</b> <span className="soft">{from ? tr`Sent from ${toolName(c, from.id)}` : c.me.from === "app" ? tr`Sent with your own email app` : tr`The inbox that sent them isn’t connected anymore`}</span></span>}
        <button type="button" className="btn" onClick={() => setEdit(true)}>{c.me ? tr`Change` : tr`Add your email`}</button></div>
      {edit && <EmailSetup action={tr`Save`} onClose={() => setEdit(false)} onSaved={() => setEdit(false)} />}
    </>
  );
}
