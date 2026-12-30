import { tr } from "../../shared/language.ts";
import "@fontsource-variable/onest";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { aiFor, AIS, inbox, spentToday, toRead, type Company } from "../../shared/model.ts";
import { call, OfficeContext, useAbout, useCompany, useNow, type Home, type Office } from "./api.ts";
import { AboutButton } from "./editors.tsx";
import { Pictures } from "./pictures.tsx";
import { StopFirst } from "./managers.tsx";
import { Picker } from "./picker.tsx";
import { isConnected, PlanHello } from "./ai.tsx";
import { Dialog, usd } from "./parts.tsx";
import { RunView } from "./run.tsx";
import { Inbox } from "./inbox.tsx";
import { Board, Forum, Rules, Settings, Team } from "./views.tsx";
import { Connections } from "./connections.tsx";
import { Arrivals, useArrivals } from "./arrivals.tsx";
import { Routines } from "./routines.tsx";
import { Terminal } from "./terminal.tsx";
import { Welcome } from "./welcome.tsx";
import "./style.css";

// The address after # says where you are: company/view/item.
function useAddress() {
  const read = () => decodeURIComponent(location.hash.slice(1)).split("/");
  const [a, set] = useState(read);
  useEffect(() => { const f = () => set(read()); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return a;
}
const VIEWS = [["team", tr`Team`], ["board", tr`Board`], ["inbox", tr`Inbox`], ["routines", tr`Routines`], ["rules", tr`Rules`], ["forum", tr`Forum`], ["connections", tr`Connections`]];

/** The screens of a company. */
function Shell({ office, view, item, left, right, home, unread = 0, id = "", onKey = () => {} }: { office: Office; id?: string; view: string; item?: string; left: React.ReactNode; right?: React.ReactNode; home: Home; unread?: number; onKey?: () => void }) {
  const { c, open, now } = office;
  // Opening a piece of work keeps the screen behind it.
  const [behind, setBehind] = useState(view === "work" ? "board" : view);
  useEffect(() => { if (view !== "work") setBehind(view); }, [view]);
  const shown = view === "work" ? behind : view;
  const run = view === "work" ? c.runs.find((r) => r.id === item) : undefined;
  const waiting = inbox(c).length;
  const arrived = useArrivals(c, open);
  return (
    <OfficeContext.Provider value={office}>
      <header className="top">
        {left}
        <nav aria-label={tr`Screens`}>{VIEWS.map(([id, name]) => <button key={id} aria-current={shown === id ? "page" : undefined} className={id === "inbox" && arrived.length ? "lit" : ""} onClick={() => open(id)}>{name}{id === "inbox" && waiting > 0 && <em aria-label={tr`${waiting} waiting`}>{waiting}</em>}{id === "inbox" && !waiting && toRead(c).length > 0 && <em className="new" aria-label={tr`${toRead(c).length} to read`}>{toRead(c).length}</em>}{id === "forum" && unread > 0 && <em className="new" aria-label={tr`${unread} new`}>{unread}</em>}</button>)}</nav>
        <div className="row"><span className="soft money">{tr`Today ${usd(spentToday(c, now, false))} of ${usd(c.dailyLimitUsd)}`}</span>{right}</div>
      </header>
      <main className={`view on-${shown}`}>
        {shown === "board" ? <Board item={view === "board" ? item : undefined} /> : shown === "inbox" ? <Inbox id={view === "inbox" ? item : undefined} /> : shown === "rules" ? <Rules number={view === "rules" && item ? +item : undefined} />
          : shown === "routines" ? <Routines /> : shown === "forum" ? <Forum id={view === "forum" ? item : undefined} /> : shown === "connections" ? <Connections id={id} item={view === "connections" ? item : undefined} /> : shown === "settings" ? <Settings id={id} home={home} onKey={onKey} /> : <Team arrived={arrived} />}
      </main>
      <Arrivals runs={arrived} />
      <Terminal />
      {view === "work" && <Dialog title={run?.title ?? tr`This work isn’t here anymore`} wide="full" onClose={() => open(behind)}>{run && <RunView key={run.id} run={run} onOpen={(id) => open(`work/${id}`)} />}</Dialog>}
    </OfficeContext.Provider>
  );
}

function Live({ home, id, view, item, reload }: { home: Home; id: string; view: string; item?: string; reload: () => void }) {
  const { company, error, load } = useCompany(id);
  const now = useNow();
  const [problem, setProblem] = useState("");
  const open = useCallback((v: string) => { location.hash = `${id}/${v}`; }, [id]);
  const [asking, setAsking] = useState<{ stops: string[]; answer: (yes: boolean) => void }>();
  const act: Office["act"] = useCallback(async (action) => {
    try { const r = await call(`companies/${id}/do`, action); setProblem(""); await load(); return r; } catch (e) {
      const { stops, message } = e as Error & { stops?: string[] };
      if (!stops) return void setProblem(message);
      // The change would stop someone's work, so the person decides about that first.
      await load();
      const yes = await new Promise<boolean>((answer) => setAsking({ stops, answer }));
      setAsking(undefined);
      return yes ? act({ ...action, stop: [...(action.stop as string[] ?? []), ...stops] }) : undefined;
    }
  }, [id, load]);
  useEffect(() => { if (company) document.title = `${inbox(company).length ? `(${inbox(company).length}) ` : ""}${company.name}`; }, [company]);
  const office = useMemo(() => company && ({ c: company, id, now, connected: isConnected(home), onPlan: home.plan === "on", act, open }), [company, id, now, home, act, open]);
  // New forum messages are counted until you open the forum on this computer.
  const latest = company?.posts.filter((x) => x.by !== "you").map((x) => x.at).sort() ?? [];
  const [seen, setSeen] = useState(() => localStorage.getItem(`forum-${id}`) ?? "");
  const newest = latest.at(-1) ?? "";
  useEffect(() => { if (view === "forum" && newest > seen) { localStorage.setItem(`forum-${id}`, newest); setSeen(newest); } }, [view, newest, seen, id]);
  useEffect(() => { localStorage.setItem("last", id); }, [id]);
  const unread = latest.filter((at) => at > seen).length;
  const message = problem || error;
  const alert = message && <div className="toast" role="alert"><span>{message}</span>{problem && <button className="x" onClick={() => setProblem("")} aria-label={tr`Dismiss`}>×</button>}</div>;
  // The chosen AIs that aren't connected. Another one takes over, if there is one.
  const wanted = new Set(company?.employees.map((e) => aiFor(company, e.id)).map((ai) => (ai === "opus" ? "claude" : ai)));
  const lacking = [...wanted].filter((ai) => !home[ai]);
  const instead = home.claude ? "Claude Sonnet" : home.chatgpt ? "ChatGPT" : undefined;
  if (!office) return <main className="empty">{alert || <p className="soft">{tr`Opening`}</p>}{error && <button className="btn" onClick={() => { location.hash = "new"; }}>{tr`See all companies`}</button>}</main>;
  return (
    <>
      {home.practice && <p className="strip">{tr`Practice mode. The work is made up, and nothing costs money.`}</p>}
      {lacking.length > 0 && <p className="strip">{home.plan === "again" && lacking.includes("chatgpt") ? tr`Your ChatGPT sign-in ended. ` : ""}{!instead ? tr`Your team can’t work yet. ` : tr`${lacking.map((ai) => AIS[ai].name.split(" ")[0]).join(tr` and `)} ${lacking.length > 1 ? tr`aren’t` : tr`isn’t`} connected, so ${instead} does that work for now. `}
        <button className="link" onClick={() => open("settings")}>{instead ? tr`Change it in Settings` : tr`Connect Claude or ChatGPT`}</button></p>}
      <Shell office={office} view={view} item={item} id={id} home={home} onKey={reload}
        left={<Picker home={home} id={id} name={company!.name} onPick={(x) => { location.hash = x; reload(); }} />} unread={unread}
        right={<><AboutHere /><button className="link" aria-current={view === "settings" ? "page" : undefined} onClick={() => open("settings")}>{tr`Settings`}</button></>} />
      {asking && <StopFirst key={asking.stops.join()} c={company!} now={now} stops={asking.stops} onAnswer={asking.answer} />}
      <Dock>{alert}</Dock>
    </>
  );
}
const AboutHere = () => <AboutButton about={useAbout()} more={<Pictures />}>{tr`About the company`}</AboutButton>;
/** Messages must sit above an open dialog, which the browser always draws on top. */
function Dock({ children }: { children: React.ReactNode }) {
  const ref = useCallback((el: HTMLDivElement | null) => { if (el) { el.hidePopover?.(); el.showPopover?.(); } }, [children]);
  return children ? <div ref={ref} popover="manual" className="dock">{children}</div> : null;
}

function App() {
  const [id, view = "team", ...rest] = useAddress();
  const [home, setHome] = useState<Home>();
  const [error, setError] = useState("");
  const load = useCallback(() => call<Home>("companies").then((h) => { setHome(h); setError(""); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load, id]);
  if (!home) return <main className="empty"><p>{error}</p></main>;
  // Whoever comes back wants to go on where they were.
  const last = home.companies.find((x) => x.id === localStorage.getItem("last"));
  if (!id && last) { location.replace(`#${last.id}`); return null; }
  if (home.companies.some((x) => x.id === id)) return <><PlanHello home={home} /><Live key={id} home={home} id={id} view={view} item={rest.join("/") || undefined} reload={load} /></>;
  return <><PlanHello home={home} /><Welcome home={home} onOpen={async (x, view) => { await load(); location.hash = view ? `${x}/${view}` : x; }} onKey={load} /></>;
}

createRoot(document.getElementById("root")!).render(<App />);
export type { Company };
