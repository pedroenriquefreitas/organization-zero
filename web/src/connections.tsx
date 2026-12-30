// Connecting the tools a company already uses. The person only needs to know the name of the tool.
import { listed, tr } from "../../shared/language.ts";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { mailNamed, mailOf, MAILS, missing, serviceNamed, serviceOf, SERVICES, toolName, toolsOf, type Connection, type Guide, type Mail, type Service, type Trouble } from "../../shared/connections.ts";
import type { Company, Job } from "../../shared/model.ts";
import { call, stream, useOffice } from "./api.ts";
import { DatabaseSettings } from "./database.tsx";
import { Dialog, Field, Icon, Link, site } from "./parts.tsx";
import { Write } from "./voice.tsx";

type Has = Pick<Company, "database" | "connections">;
/** "Reads PostHog and your database" */
export const readsText = (c: Pick<Company, "connections">, j: Job) => (toolsOf(j).length ? tr`Reads ${listed(toolsOf(j).map((id) => (id === "database" ? tr`your database` : toolName(c, id))))}` : "");
export const needsText = (c: Has, j: Job) => { const m = missing(c, j); return m.length ? tr`Needs ${listed(m.map((id) => toolName(c, id)))}` : ""; };
/** Every connection that some job waits for, with those jobs. */
export function waitingFor(c: Has & { jobs: Job[] }) {
  const ids = [...new Set(c.jobs.flatMap((j) => missing(c, j)))];
  return ids.map((id) => ({ id, jobs: c.jobs.filter((j) => missing(c, j).includes(id)) }));
}

type Open = { service: Service; mail?: Mail; again?: string } | { inboxes: true } | { guide: Guide } | { manual: true } | { tools: Connection } | { database: true };

export function Connections({ id, item }: { id: string; item?: string }) {
  const { c, open } = useOffice();
  const [shown, setShown] = useState<Open>();
  const [name, setName] = useState("");
  const [ask, setAsk] = useState<{ name: string; lines: string[] }>();
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const asking = useRef<AbortController>(null);
  useEffect(() => () => asking.current?.abort(), []);
  const waiting = waitingFor(c);

  const search = async (wanted: string) => {
    const stop = asking.current = new AbortController();
    setAsk({ name: wanted, lines: [] });
    try {
      for await (const x of stream(`companies/${id}/connection`, { type: "guide", name: wanted }, stop.signal)) {
        if (x.error) throw new Error(x.error);
        if (x.text) setAsk((a) => a && { ...a, lines: [...a.lines, x.kind === "search" ? tr`Searching the web for “${x.text}”` : x.kind === "read" ? tr`Reading ${site(x.text)}` : x.text] });
        if (x.guide) { const known = serviceNamed(x.guide.name); setShown(known ? choose(known, x.guide.name) : { guide: x.guide }); setName(""); }
      }
    } catch (e) { if (!stop.signal.aborted) setError((e as Error).message); }
    setAsk(undefined);
  };
  /** What the app already knows opens at once, for free. Everything else is looked up. */
  const find = (wanted: string) => {
    setError(""); setDone("");
    const known = serviceNamed(wanted);
    const saved = c.guides.find((g) => [g.name, g.id].some((x) => x.toLowerCase() === wanted.trim().toLowerCase()));
    if (known) { setShown(choose(known, wanted)); setName(""); } else if (saved) setShown({ guide: saved }); else search(wanted.trim());
  };
  // Coming from a job that waits for something.
  useEffect(() => {
    if (!item || c.connections.some((x) => x.id === item)) return;
    const s = serviceOf(item), saved = c.guides.find((g) => g.id === item);
    if (s) setShown(choose(s)); else if (saved) setShown({ guide: saved }); else setName(toolName(c, item));
  }, [item]);
  const close = () => { setShown(undefined); if (item) open("connections"); };
  const connected = (id: string, name: string, place?: string) => {
    close();
    const jobs = c.jobs.filter((j) => j.uses?.includes(id) && missing(c, j).every((x) => x === id));
    const more = [...new Set(c.jobs.filter((j) => j.uses?.includes(id)).flatMap((j) => missing(c, j)))].filter((x) => x !== id);
    setDone(tr`${name} is connected.${place ? tr` Your data is in ${tr(place)}.` : ""} ${jobs.length ? tr`${listed(jobs.map((j) => `“${j.title}”`))} can start now.` : more.length ? tr`Next, connect ${listed(more.map((x) => toolName(c, x)))}.` : serviceOf(id)?.kind === "open" ? tr`Everyone with the internet can use it now.` : serviceOf(id)?.kind === "blog" ? tr`Finished work now has a button for it.` : tr`Choose it in a job, and the employee can read it.`}`);
  };
  const again = (x: Connection) => { const s = serviceOf(x.id), g = c.guides.find((g) => g.id === x.id); return x.kind === "email" ? { service: serviceOf("email")!, mail: MAILS.find((m) => m.id === x.mail), again: x.id } : s ? { service: s } : g ? { guide: g } : { manual: true as const }; };
  const tiles = SERVICES.filter((s) => s.kind !== "email" && (s.kind === "database" ? !c.database : !c.connections.some((x) => x.id === s.id)));
  const guides = c.guides.filter((g) => !c.connections.some((x) => x.id === g.id));
  return (
    <div className="page narrow connections">
      <div><h2>{tr`Connections`}</h2><p className="soft">{tr`Let your employees read the tools you already use. They can only read, never change anything. Your keys stay in a file on this computer.`}</p></div>
      {done && <p className="goodnews" role="status"><Icon name="check" /> {done}</p>}
      {waiting.length > 0 && <section className="waits" aria-label={tr`Jobs that wait`}><b>{tr`${waiting.length === 1 ? tr`One tool is` : tr`${waiting.length} tools are`} missing`}</b>
        <ul>{waiting.map((w) => <li key={w.id}><span>{toolName(c, w.id)}<small>{tr`For ${listed(w.jobs.map((j) => `“${j.title}”`))}`}</small></span><button className="btn main" disabled={!!ask} onClick={() => find(toolName(c, w.id))}>{tr`Connect`}</button></li>)}</ul></section>}

      {ask ? <section className="finding" aria-label={tr`Looking it up`}><b>{tr`Finding out how to connect ${ask.name}`}</b>
        <div className="lines" role="log">{ask.lines.map((l, i) => <p key={i}>{l}</p>)}<p className="cursor" aria-hidden="true" /></div>
        <div className="row"><button className="btn" onClick={() => { asking.current?.abort(); setAsk(undefined); }}>{tr`Cancel`}</button><span className="soft">{tr`This can take a minute.`}</span></div></section>
        : <form className="lookup" onSubmit={(e: FormEvent) => { e.preventDefault(); find(name); }}>
          <Field label={tr`Which tool do you use?`} hint={tr`Just write its name. An agent reads on the web how to connect it, and comes back with simple steps.`}><Write single required minLength={2} maxLength={60} value={name} onText={setName} placeholder={tr`For example: Zendesk, Stripe or Google Analytics`} /></Field>
          <div className="row"><button className="btn main">{tr`Show me how`}</button><span className="soft">{tr`It uses your AI key, up to about US$0.15. The tools below are free.`}</span></div>
        </form>}
      {error && <p className="banner" role="alert">{error}</p>}

      {(c.connections.length > 0 || c.database) && <section><h3>{tr`Connected`}</h3><ul className="tools-on">
        {c.connections.map((x) => { const on = x.tools.filter((t) => t.on).length, used = c.jobs.filter((j) => j.uses?.includes(x.id));
          return <li key={x.id}><span><b>{tr(x.name)}</b><small>{x.kind === "blog" ? tr`Finished texts can go to ${x.account}, when you press the button.` : <>{on ? (x.kind === "email" ? tr`Reads ${x.account ?? tr`the inbox`}` : tr`Can look up ${on} of ${x.tools.length} things`) : tr`Nothing is switched on yet`}. {x.kind === "open" ? tr`Everyone with the internet can use it` : used.length ? tr`Used for ${listed(used.map((j) => `“${j.title}”`))}` : tr`No job uses it yet`}.</>}</small></span>
            <button className="btn" onClick={() => setShown({ tools: x })}>{on || x.kind === "blog" ? tr`Change` : tr`Choose`}</button></li>; })}
        {c.database && <li><span><b>MongoDB</b><small>“{c.database.name}”. {c.jobs.some((j) => j.data) ? tr`Used for ${listed(c.jobs.filter((j) => j.data).map((j) => `“${j.title}”`))}` : tr`No job uses it yet`}.</small></span><button className="btn" onClick={() => setShown({ database: true })}>{tr`Change`}</button></li>}
      </ul></section>}

      <section><h3>{tr`Email`}</h3><p className="soft">{tr`You can connect as many inboxes as you need.`}</p><Inboxes onPick={(x) => { setDone(""); setShown(x); }} /></section>
      {tiles.length + guides.length > 0 && <section><h3>{tr`Other tools, ready to connect`}</h3><div className="tiles">
        {tiles.map((s) => <button key={s.id} onClick={() => { setDone(""); setShown(choose(s)); }}><b>{tr(s.name)}</b><small>{tr(s.what)}</small></button>)}
        {guides.map((g) => <button key={g.id} onClick={() => { setDone(""); setShown({ guide: g }); }}><b>{g.name}</b><small>{g.url ? tr`The steps you asked for are saved` : tr`You asked, and it can’t be connected yet`}</small></button>)}
      </div></section>}
      <button className="link" onClick={() => setShown({ manual: true })}>{tr`I already have the MCP address of a tool`}</button>

      {shown && ("database" in shown ? <Dialog title="MongoDB" wide onClose={close}><DatabaseSettings id={id} /></Dialog>
        : "inboxes" in shown ? <Dialog title={tr`Which email do you use?`} wide onClose={close}><Inboxes onPick={setShown} /></Dialog>
        : "tools" in shown ? <Choose id={id} x={shown.tools} onAgain={() => setShown(again(shown.tools))} onClose={close} />
          : <Connect id={id} what={shown} onClose={close} onDone={connected} onSearch={(n) => { close(); search(n); }} />)}
    </div>
  );
}
/** "Gmail" opens Gmail. "My inbox" could be any of them, so the person chooses. */
const choose = (s: Service, named = ""): Open => (s.kind === "database" ? { database: true } : s.kind === "email" ? (mailNamed(named) ? { service: s, mail: mailNamed(named) } : { inboxes: true }) : { service: s });
const Inboxes = ({ onPick }: { onPick: (x: Open) => void }) => (
  <div className="tiles">{MAILS.filter((m) => !m.rare).map((m) => <button key={m.id} className={m.cannot ? "cannot" : ""} onClick={() => onPick({ service: serviceOf("email")!, mail: m })}><b>{tr(m.name)}</b><small>{tr(m.what)}</small></button>)}
    <button onClick={() => onPick({ service: serviceOf("email")! })}><b>{tr`Another email`}</b><small>{tr(serviceOf("email")!.what)}</small></button></div>
);

/** The steps and the form in one place, for a ready-made tool, one an agent looked up, or an address the person has. */
function Connect({ id, what, onClose, onDone, onSearch }: { id: string; what: { service: Service; mail?: Mail; again?: string } | { guide: Guide } | { manual: true }; onClose: () => void; onDone: (id: string, name: string, place?: string) => void; onSearch: (name: string) => void }) {
  const s = "service" in what ? what.service : undefined, g = "guide" in what ? what.guide : undefined;
  const mail = "service" in what ? what.mail : undefined;
  const [f, set] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure>();
  const typed = (key: string) => ({ value: f[key] ?? "", onChange: (e: { target: { value: string } }) => set((f) => ({ ...f, [key]: e.target.value })) });
  const secret = { type: "password", autoComplete: "off", required: true } as const;
  const blanks = [...(g?.url ?? "").matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  const url = g?.url.replace(/\{(\w+)\}/g, (all, b) => f[`blank-${b}`]?.trim() || all) ?? "";
  const name = tr(mail?.name ?? s?.name ?? g?.name ?? "");
  // The end of the address can say which company it is, also when the person chose "Another email".
  const found = mailOf(f.user), at = mail ?? found;
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(undefined);
    try {
      const { id: made, place } = await call(`companies/${id}/connection`, { type: "connect", ...(s ? { service: s.id, ...f, ...(at ? { mail: at.id, host: "" } : {}), ...("again" in what && what.again ? { id: what.again } : {}) } : g ? { id: g.id, name: g.name, url, keys: g.keys.map((k, i) => ({ ...k, value: f[`key-${i}`] })) } : f) });
      onDone(made, at?.name ?? (name || f.name), place);
    } catch (x) { setError(x as Failure); }
    setBusy(false);
  };
  const steps: [string, string?][] = s?.steps ?? g?.steps.map((x): [string, string?] => [x.text, x.link]) ?? [];
  return (
    <Dialog title={name ? tr`Connect ${name}` : tr`Connect with an address`} wide onClose={onClose}>
      <form className="connect" onSubmit={send}>
        {g && <p>{g.summary}</p>}
        {s?.kind === "email" && (mail?.cannot || (!mail && found?.cannot) ? <p className="where careful">{tr((mail ?? found)!.cannot!)}</p> : <p>{tr`Employees can see who wrote and read the text. They can’t answer, delete or move anything, and emails stay unread. Emails with sign-in codes are hidden from them.`}</p>)}
        {s?.kind === "email" && !mail?.cannot && <>
          <Steps steps={at?.cannot ? [] : at?.steps ?? [[tr`In the settings of your email, look for “app password” and create one. If there is none, your usual password may work.`], [tr`Copy it and paste it here.`]]} />
          <Field label={tr`Email address`}><input type="email" required autoComplete="off" placeholder={mail?.id === "gmail" ? "support@gmail.com" : "hello@yourcompany.com"} {...typed("user")} /></Field>
          <Field label={tr`App password`}><input {...secret} {...typed("password")} /></Field>
          {!at && f.user?.includes("@") && <Field label={tr`Mail server`} hint={tr`Your email company calls it the IMAP server. If Google runs this address, close this and choose Gmail.`}><input required placeholder="imap.example.com" {...typed("host")} /></Field>}</>}
        {s?.kind === "open" && <p>{tr`These numbers and reports are public, so there is no key, and they cost nothing extra. Every employee who can use the internet looks here first, before searching the web.`}</p>}
        <Steps steps={steps} />
        {s?.extra && <Field label={tr(s.extra.label)} hint={tr(s.extra.hint)}><input required={s.kind !== "open" && s.kind !== "google"} type={s.kind === "open" ? "email" : "text"} autoComplete={s.kind === "open" ? "email" : "off"} {...typed("extra")} /></Field>}
        {(s?.kind === "mcp" || s?.kind === "api") && <Field label={tr`Key from ${tr(s.name)}`}><input {...secret} placeholder={s.key} {...typed("key")} /></Field>}
        {s?.kind === "google" && <Field label={tr`File from Google`} hint={tr`The app keeps the key in it on this computer, and gives it only to Google.`}><input type="file" required accept=".json,application/json" onChange={(e) => { const file = e.target.files?.[0]; if (file) void file.text().then((key) => set((f) => ({ ...f, key }))); }} /></Field>}
        {s?.kind === "blog" && <>
          <Field label={tr`User name`}><input required autoComplete="off" {...typed("user")} /></Field>
          <Field label={tr`Application password`}><input {...secret} {...typed("password")} /></Field></>}
        {g?.url && <>
          {blanks.map((b) => <Field key={b} label={tr`Your ${b.replaceAll("_", " ")}`} hint={tr`A part of the address that is only yours.`}><input required pattern="[A-Za-z0-9._\-]+" autoComplete="off" {...typed(`blank-${b}`)} /></Field>)}
          <Where g={g} url={url} />
          {g.keys.map((k, i) => <Field key={i} label={tr`${k.label} from ${g.name}`}><input {...secret} {...typed(`key-${i}`)} /></Field>)}</>}
        {"manual" in what && <><p>{tr`Many tools have an address for AI agents, called an MCP server. Look for “MCP” in the tool’s help pages.`}</p>
          <Field label={tr`Name`}><input required maxLength={40} placeholder={tr`Our shop`} {...typed("name")} /></Field>
          <Field label={tr`Address`}><input required type="url" placeholder="https://mcp.example.com/mcp" {...typed("url")} /></Field>
          <Field label={tr`Key`} hint={tr`Leave it empty if the tool doesn’t need one.`}><input type="password" autoComplete="off" {...typed("key")} /></Field>
          <details className="more"><summary>{tr`The key goes in another header`}</summary><div><Field label={tr`Name of the header`}><input placeholder="Authorization" {...typed("header")} /></Field></div></details></>}
        {error && <Failed e={error} />}
        {(!g || g.url) && !at?.cannot && <><div className="row"><button className="btn main" disabled={busy}>{busy ? tr`Trying it` : tr`Connect`}</button>{g && <Again g={g} onSearch={onSearch} />}</div>
          <p className="soft">{s?.kind === "open" ? tr`The app tries it right away and tells you if it worked.` : s?.kind === "blog" ? tr`The app only checks that it can get in. Nothing goes on your blog until you press the button on a finished text, and employees never see the password.` : <>{tr`The app tries it right away and tells you if it worked. The key stays on this computer. What employees read is sent to Claude or ChatGPT, whichever you use, and never to DeepSeek.`}</>}</p></>}
        {g && !g.url && <Again g={g} onSearch={onSearch} />}
      </form>
    </Dialog>
  );
}
const Again = ({ g, onSearch }: { g: Guide; onSearch: (name: string) => void }) => <button type="button" className="btn quiet" onClick={() => onSearch(g.name)}>{tr`Look it up again`}</button>;
const Steps = ({ steps }: { steps: [string, string?][] }) => (steps.length ? <ol className="steps">{steps.map(([text, link], i) => <li key={i}><span>{tr(text)}{link && <> <Link url={link} /></>}</span></li>)}</ol> : null);

/** Whoever has this address gets the key. So it's shown, with where it came from, before the key is typed. */
function Where({ g, url }: { g: Guide; url: string }) {
  const note = (t: ReactNode) => <p className={g.site === "same" && g.answers !== "no" ? "where" : "where careful"}>{t}{g.source && <> {tr`Found on`} <a href={g.source} target="_blank" rel="noreferrer">{tr`this page of ${site(g.source)}`}</a>.</>}</p>;
  return note(<>{tr`Your key will go to`} <b>{site(url.replace(/\{\w+\}/g, "…"))}</b>. {g.site === "same" ? tr`That is ${g.name}’s own website.` : tr`The app can’t confirm that this belongs to ${g.name}. Open the page and check it before you paste a key.`}
    {g.answers === "no" && tr` The app tried this address and nothing answered as expected, so it may not work.`}</>);
}

/** What employees can look up in one tool. */
function Choose({ id, x, onAgain, onClose }: { id: string; x: Connection; onAgain: () => void; onClose: () => void }) {
  const { c } = useOffice();
  const now = c.connections.find((y) => y.id === x.id) ?? x;
  const [on, setOn] = useState(now.tools.filter((t) => t.on).map((t) => t.name));
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<Failure>();
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const send = async (data: object, then?: () => void) => { setBusy(true); setError(undefined); try { await call(`companies/${id}/connection`, { id: x.id, ...data }); then?.(); } catch (e) { setError(e as Failure); } setBusy(false); };
  const list = now.tools.filter((t) => `${t.name} ${t.about}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <Dialog title={toolName(c, x.id)} wide onClose={onClose}>
      {x.kind === "blog" ? <p>{tr`When you press “Put it on the blog” on finished work, it goes to ${x.account}. Employees can’t do that and can’t open the blog.`}</p> : <p>{tr`What employees can look up in ${tr(x.name)}. Things that change something are never on this list. Fewer is better, because each one makes a job a little more expensive.`}</p>}
      {now.tools.length > 12 && <input aria-label={tr`Find in this list`} placeholder={tr`Find in this list`} value={filter} onChange={(e) => setFilter(e.target.value)} />}
      <ul className="lookups">{list.map((t) => (
        <li key={t.name}><label><input type="checkbox" checked={on.includes(t.name)} onChange={(e) => setOn(e.target.checked ? [...on, t.name] : on.filter((n) => n !== t.name))} />
          <span><b>{t.name.replace(/[_-]+/g, " ")}</b><small>{t.about}{t.unsure && <em> {tr`${x.name} doesn’t say if this only reads. Switch it on only if you’re sure.`}</em>}{t.heavy && <em> {tr`Makes jobs more expensive.`}</em>}</small></span></label></li>))}</ul>
      {error && <Failed e={error} />}
      <div className="row">{x.kind !== "blog" && <button className="btn main" disabled={busy || !on.length} onClick={() => send({ type: "tools", on }, onClose)}>{tr`Save`}</button>}
        <button className="btn" disabled={busy} onClick={() => send({ type: "refresh" })}>{busy ? tr`Trying it` : tr`Try the connection`}</button>{x.kind !== "open" && <button className="btn" onClick={onAgain}>{tr`New key`}</button>}
        <button className="btn quiet" disabled={busy} onClick={() => (sure ? send({ type: "disconnect" }, onClose) : setSure(true))}>{sure ? tr`Yes, disconnect it` : tr`Disconnect`}</button></div>
    </Dialog>
  );
}

type Failure = Error & { trouble?: Trouble };
/** What went wrong, in the tool's own words, and what to check. */
function Failed({ e }: { e: Failure }) {
  const t = e.trouble;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [e]);
  return (
    <div className="failed" role="alert" ref={box}>
      <b>{e.message}</b>
      {t?.said && <p>{tr`Its answer: “${t.said}”`}</p>}
      {t && t.tried.length > 1 && <p>{tr`The app tried ${listed(t.tried.map((x) => tr(x)))}.`}</p>}
      {t && t.fixes.length > 0 && <><p>{t.fixes.length > 1 ? tr`What to check, the most likely first:` : tr`What to do:`}</p><Steps steps={t.fixes.map((f) => [f.text, f.link])} /></>}
    </div>
  );
}
