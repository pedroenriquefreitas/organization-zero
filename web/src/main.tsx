import "@fontsource-variable/onest";
import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Company, Employee, Run } from "../../server/company.ts";
import "./style.css";

type State = Company & { runs: Run[]; spentTodayUsd: number };

const usd = (n: number) => `US$${n.toFixed(2)}`;
const site = (url: string) => {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
};

function Face({ employee, working }: { employee: Employee; working?: boolean }) {
  return (
    <svg className={`face ${employee.color} ${working ? "working" : ""}`} viewBox="0 0 64 64" aria-hidden="true">
      <path className="body" d="M8 18 18 7h28l10 11v36a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4z" />
      <path className="lid" d="M8 18h48" />
      <g className="eyes"><circle cx="24" cy="34" r="4" /><circle cx="40" cy="34" r="4" /></g>
    </svg>
  );
}

function RunView({ run, employee }: { run: Run; employee: Employee }) {
  const last = run.activity.at(-1);
  const trail = (
    <ol className="trail">
      {run.activity.map((a, i) => (
        <li key={i}>
          <span>{a.kind === "search" ? "Searched for" : "Read"}</span>{" "}
          {a.kind === "read" ? <a href={a.text} target="_blank" rel="noreferrer">{site(a.text)}</a> : a.text}
        </li>
      ))}
    </ol>
  );
  if (run.status === "working") {
    return (
      <div className="paper busy">
        <p className="now" aria-live="polite">
          {!last ? `${employee.name} is getting started` : last.kind === "search" ? `Searching for “${last.text}”` : `Reading ${site(last.text)}`}
        </p>
        <p className="soft">This usually takes a few minutes. You can leave this page open.</p>
        {trail}
      </div>
    );
  }
  return (
    <article className="paper">
      {run.status === "done" ? (
        <div className="work">
          <Markdown remarkPlugins={[remarkGfm]} components={{
            a: ({ node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
            img: () => null,
            table: ({ node, ...props }) => <div className="scroll"><table {...props} /></div>,
          }}>{run.result}</Markdown>
        </div>
      ) : (
        <div className="problem"><h3>{employee.name} couldn’t finish</h3><p>{run.error}</p></div>
      )}
      <footer>
        <span>Cost {usd(run.costUsd)}</span>
        {run.activity.length > 0 && <details><summary>See what {employee.name} did, {run.activity.length} {run.activity.length === 1 ? "action" : "actions"}</summary>{trail}</details>}
      </footer>
    </article>
  );
}

function App() {
  const [state, setState] = useState<State>();
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [open, setOpen] = useState<string>();

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/company");
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      setState(body);
      setOffline(false);
    } catch { setOffline(true); }
  }, []);
  useEffect(() => { load(); const timer = setInterval(load, 1500); return () => clearInterval(timer); }, [load]);

  if (!state) return <main className="empty">{offline ? "The app can’t read your company. Check the terminal where you started it." : ""}</main>;

  const run = async (job: string) => {
    setError("");
    try {
      const res = await fetch(`/api/jobs/${job}/run`, { method: "POST" });
      const body = await res.json();
      if (res.ok) setOpen(body.id); else setError(body.error);
    } catch { setError("The app isn’t answering. Check the terminal where you started it."); }
    load();
  };
  const time = (iso: string) =>
    new Date(iso).toLocaleString("en-GB", { timeZone: state.timezone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  const shown = state.runs.find((r) => r.id === open) ?? state.runs[0];
  const worker = shown && state.employees.find((e) => e.id === shown.employee);
  return (
    <>
      <header>
        <h1>{state.name}</h1>
        <p className="soft">Today {usd(state.spentTodayUsd)} of {usd(state.dailyLimitUsd)}</p>
      </header>
      {offline && <p className="banner" role="alert">The app stopped answering. Check the terminal where you started it.</p>}
      <main>
        <section className="team" aria-label="Employees">
          {state.employees.map((employee) => {
            const jobs = state.jobs.filter((j) => j.employee === employee.id);
            const busy = state.runs.some((r) => r.employee === employee.id && r.status === "working");
            return (
              <div className="employee" key={employee.id}>
                <Face employee={employee} working={busy} />
                <h2>{employee.name}</h2>
                <p className="soft">{employee.role}</p>
                {jobs.map((job) => {
                  const working = state.runs.some((r) => r.job === job.id && r.status === "working");
                  return (
                    <div className="job" key={job.id}>
                      <h3>{job.title}</h3>
                      <details><summary>{job.steps.length} steps</summary><ol>{job.steps.map((s) => <li key={s}>{s}</li>)}</ol></details>
                      <button onClick={() => run(job.id)} disabled={working}>{working ? "Working on it" : "Run this job"}</button>
                      <p className="soft">Stops at {usd(job.maxCostUsd)}</p>
                    </div>
                  );
                })}
              </div>
            );
          })}
          {error && <p className="banner" role="alert">{error}</p>}
          {state.runs.length > 1 && (
            <nav aria-label="Earlier work"><h3>Earlier work</h3>
              {state.runs.map((r) => (
                <button key={r.id} aria-current={r.id === shown?.id} onClick={() => setOpen(r.id)}>
                  <span>{r.jobTitle}</span><small>{time(r.startedAt)}{r.status === "failed" ? ", didn’t finish" : r.status === "working" ? ", working" : ""}</small>
                </button>
              ))}
            </nav>
          )}
        </section>
        <section className="desk" aria-label="Work">
          {shown && worker ? <><p className="soft when">{shown.jobTitle}, {time(shown.startedAt)}</p><RunView run={shown} employee={worker} /></>
            : <div className="empty"><p>{state.employees[0]?.name ?? "Your team"} is ready. Run the first job and the work will appear here.</p></div>}
        </section>
      </main>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
