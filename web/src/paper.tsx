// The finished work, the way the person reads it and takes it along: the text, a way to copy it, and who worked on it.
import { useState } from "react";
import { headline, siteOf, workOf, type Run } from "../../shared/model.ts";
import { gapsIn, partsOf } from "../../shared/report.ts";
import { teamBehind, type Helper } from "../../shared/plan.ts";
import { useOffice } from "./api.ts";
import { ToBlog } from "./blog.tsx";
import { EmailMe } from "./email.tsx";
import { Face, Icon, nameOf, Text } from "./parts.tsx";

export function Paper({ run }: { run: Run }) {
  const { text, sources } = workOf(run);
  if (!text) return null;
  return (
    <div className="result">
      <article className="paper" id={`paper-${run.id}`}>{partsOf(text).map((p, i) => (p.title ? <details key={i} className="fold"><summary>{p.title}</summary><Text>{p.text}</Text></details> : <Text key={i}>{p.text}</Text>))}</article>
      {sources.length > 0 && <details className="sources" open={sources.length < 6}><summary>{/\]\(https?:/.test(text) ? `${sources.length} more ${sources.length === 1 ? "page" : "pages"} they used` : sources.length === 1 ? "1 source" : `${sources.length} sources`}</summary>
        <ul>{sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.title || siteOf(s.url)}</a>{s.title && !s.title.includes(siteOf(s.url)) && <small>{siteOf(s.url)}</small>}</li>)}</ul></details>}
    </div>
  );
}

/** What only the person knows is asked in one go, and stands everywhere it belongs. It costs nothing, because no AI does it. */
export function Gaps({ run }: { run: Run }) {
  const { act } = useOffice();
  const [values, setValues] = useState<Record<string, string>>({});
  const [filled, setFilled] = useState(false);
  const gaps = run.status === "done" && !run.published ? gapsIn(run.result ?? "") : [];
  if (!gaps.length) return filled ? <p className="soft" role="status">Filled in. The text is complete.</p> : null;
  return (
    <details className="parts gaps"><summary><b>{gaps.length === 1 ? "1 gap only you can fill" : `${gaps.length} gaps only you can fill`}</b><small>write it once, and it stands everywhere</small></summary>
      <form onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "fill", run: run.id, values })) { setValues({}); setFilled(true); } }}>
        {gaps.map((g) => <label key={g} className="field"><span>{g[0].toUpperCase() + g.slice(1)}</span><input type="text" maxLength={500} value={values[g] ?? ""} onChange={(e) => setValues({ ...values, [g]: e.target.value })} /></label>)}
        <div className="row"><button className="btn main" disabled={!Object.values(values).some((v) => v.trim())}>Fill in the text</button><span className="soft">What you leave empty stays as it is.</span></div>
      </form></details>
  );
}

const count = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : "");
/** Everyone whose work is in the report, and what each of them brought. */
export function Team({ run }: { run: Run }) {
  const { c, open } = useOffice();
  const team = teamBehind(c, run);
  if (team.length < 2) return null;
  const led = { planned: "Planned the work", checked: "Checked the report", both: "Planned the work and checked the report" };
  const brought = (h: Helper) => (h.run?.id === run.id ? (run.closes ? "Put everything together and wrote this report" : "Wrote this") : h.run ? headline(h.run) : led[h.also!]);
  return (
    <section className="behind" aria-label="Who worked on this">
      <h3>{team.length} people worked on this</h3>
      <ul>{team.map((h) => {
        const e = c.employees.find((e) => e.id === h.id), looked = [count(h.searches, "search", "searches"), count(h.pages, "page read", "pages read")].filter(Boolean).join(", ");
        const inside = <><Face e={e} size={36} /><span><b>{nameOf(c, h.id)}</b><small>{e?.role}</small></span><span>{brought(h)}{h.run && h.also && <small>{led[h.also]}</small>}</span><small>{looked}</small></>;
        return <li key={h.id}>{h.run && h.run.id !== run.id ? <button onClick={() => open(`work/${h.run!.id}`)} title={`See what ${nameOf(c, h.id)} did`}>{inside}</button> : <div>{inside}</div>}</li>;
      })}</ul>
    </section>
  );
}

/** Copies what is on the page, without the title on top, which only says what this is. It keeps its form in a document, and is plain text everywhere else. */
function Copy({ run }: { run: Run }) {
  const [state, setState] = useState("");
  const copy = async () => {
    const paper = document.getElementById(`paper-${run.id}`)?.cloneNode(true) as HTMLElement | undefined;
    if (!paper) return;
    const top = paper.querySelector(".work > :first-child");
    if (top && /^H[1-3]$/.test(top.tagName) && top.nextElementSibling) top.remove();
    // What is folded away comes along, with its title.
    for (const fold of paper.querySelectorAll("details.fold")) { const title = document.createElement("h2"); title.textContent = fold.querySelector("summary")!.textContent; fold.querySelector("summary")!.remove(); fold.replaceWith(title, ...fold.childNodes); }
    // A picture made of boxes means nothing elsewhere, so the copy has its numbers.
    for (const chart of paper.querySelectorAll(".chart")) { const title = document.createElement("p"), bold = document.createElement("b"); bold.textContent = chart.querySelector("figcaption")!.textContent; title.append(bold); chart.replaceWith(title, chart.querySelector("table")!); }
    // Only what is on the page has line breaks between its paragraphs, so the copy goes there for a moment.
    paper.removeAttribute("id");
    paper.className = "copying";
    document.body.append(paper);
    const text = paper.innerText.trim(), html = paper.innerHTML;
    paper.remove();
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }), "text/html": new Blob([html], { type: "text/html" }) })]);
      setState("Copied");
    } catch { setState("The browser didn’t allow copying"); }
    setTimeout(() => setState(""), 3000);
  };
  return <button className="btn iconed" onClick={copy}><Icon name={state === "Copied" ? "check" : "copy"} /> <span role="status">{state || "Copy the text"}</span></button>;
}

/** What to do with finished work. The app can't post or send it anywhere, so these are the ways out. */
export const Take = ({ run }: { run: Run }) => (workOf(run).text ? <><Copy run={run} /><EmailMe run={run} /><ToBlog run={run} /></> : null);
