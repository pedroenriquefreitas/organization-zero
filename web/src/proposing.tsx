// The team appears here person by person, while the AI is still putting it together.
import { tr } from "../../shared/language.ts";
import { useEffect, useRef, useState } from "react";
import { COLORS, SHAPES } from "../../shared/model.ts";
import { Face } from "./parts.tsx";

export type SoFar = { employees: { name: string; role: string }[]; jobs: { title: string; employee: string }[]; rules: string[] };

export function Proposing({ company, about, changing, soFar, onCancel }: { company: string; about: string; /** There is already a team. */ changing?: boolean; soFar: SoFar; onCancel: () => void }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => { const t = setInterval(() => setSeconds((s) => s + 1), 1000); return () => clearInterval(t); }, []);
  const { employees, jobs, rules } = soFar;
  const lines = [
    tr`Reading what you want: ${about.length > 140 ? `${about.slice(0, 140)}…` : about}`,
    ...(seconds >= 3 || employees.length ? [tr`Thinking about who ${company} needs`] : []),
    ...employees.map((e) => tr`Found a place for ${e.name}, ${e.role}`),
    ...jobs.map((j) => tr`Gave ${j.employee} a job: ${j.title}`),
    ...rules.map((r, i) => tr`Wrote rule ${i + 1}: ${r}`),
  ];
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [lines.length]);
  const step = rules.length ? 3 : jobs.length ? 2 : employees.length ? 1 : 0;
  // Empty places keep the page still while people arrive.
  const places = Math.max(changing ? 2 : 4, employees.length);
  return (
    <div className="proposing">
      <h1>{[tr`Getting to know`, tr`Choosing people for`, tr`Giving out the work at`, tr`Writing the rules of`][step]} {company}</h1>
      <div className="meter" role="progressbar" aria-label={tr`Putting your team together`} aria-valuemin={0} aria-valuemax={4} aria-valuenow={step}>{[0, 1, 2, 3].map((i) => <i key={i} className={i < step ? "full" : i === step ? "now" : ""} />)}</div>
      <div className="arrivals">{Array.from({ length: places }, (_, i) => {
        const e = employees[i];
        if (!e) return <section key={i} className="vacant" aria-hidden="true"><Face e={{ color: COLORS[i % 6], shape: SHAPES[i % 6] }} size={64} working /></section>;
        return (
          <section key={i} className="here"><Face e={{ color: COLORS[i % 6], shape: SHAPES[i % 6] }} size={64} /><b>{e.name}</b><small>{e.role}</small>
            <ul>{jobs.filter((j) => j.employee === e.name).map((j) => <li key={j.title}>{j.title}</li>)}</ul></section>
        );
      })}</div>
      <div className="lines" ref={log} role="log" aria-label={tr`What the app is doing`}>{lines.map((l, i) => <p key={i} className="line"><span><b>{tr`[Organization Zero]`}</b> {l}</span></p>)}<p className="cursor" aria-hidden="true" /></div>
      <div className="row"><button className="btn" onClick={onCancel}>{tr`Cancel`}</button><span className="soft">{tr`${seconds < 60 ? tr`This usually takes less than a minute.` : tr`Taking a little longer than usual.`} You can change everything after.`}</span></div>
    </div>
  );
}
