// The finished work, the way the person reads it and takes it along: the text, a way to copy it, and who worked on it.
import { tr } from "../../shared/language.ts";
import { useState } from "react";
import { headline, siteOf, workOf, type Run } from "../../shared/model.ts";
import { gapsIn, partsOf, piecesOf, type Piece } from "../../shared/report.ts";
import { teamBehind, type Helper } from "../../shared/plan.ts";
import { useOffice } from "./api.ts";
import { ToBlog } from "./blog.tsx";
import { EmailMe } from "./email.tsx";
import { Face, Icon, nameOf, Text } from "./parts.tsx";
import { Change } from "./run.tsx";

const Body = ({ text }: { text: string }) => <>{partsOf(text).map((p, i) => (p.title ? <details key={i} className="fold"><summary>{p.title}</summary><Text>{p.text}</Text></details> : <Text key={i}>{p.text}</Text>))}</>;

/** One finished piece of a bigger result. It can be taken along, changed and ticked off without the others. */
function PieceView({ run, piece: { n, title, text }, onDone }: { run: Run; piece: Piece; onDone?: (did: string) => void }) {
  const { act } = useOffice();
  const [changing, setChanging] = useState(false);
  const id = `piece-${run.id}-${n}`, done = run.status === "done", used = done && !!run.used?.includes(n);
  const open = !run.published && (done || (run.status === "waiting" && ["review", "check"].includes(run.waiting!.kind)));
  return (
    <section className={used ? "piece used" : "piece"} aria-label={tr`Part ${n}: ${title}`}>
      <div id={id}><h2><span className="nr">{n}</span> {title}</h2><Body text={text} /></div>
      {changing ? <Change run={run} piece={n} onDone={onDone} onBack={() => setChanging(false)} />
        : <div className="row takes"><Copy from={id} words={tr`Copy this part`} />{open && <button className="btn" onClick={() => setChanging(true)}>{tr`Change only this`}</button>}
          {done && <label className="tick"><input type="checkbox" checked={used} onChange={(e) => act({ type: "used", run: run.id, piece: n, on: e.target.checked })} />{tr`Used it`}</label>}</div>}
    </section>
  );
}

export function Paper({ run, onDone }: { run: Run; onDone?: (did: string) => void }) {
  const { text, sources } = workOf(run);
  if (!text) return null;
  const big = piecesOf(text);
  return (
    <div className="result">
      <article className="paper" id={`paper-${run.id}`}>{big ? <>
        {big.intro && <Body text={big.intro} />}
        {big.pieces.map((p) => <PieceView key={p.n} run={run} piece={p} onDone={onDone} />)}
        {big.rest && <Body text={big.rest} />}</> : <Body text={text} />}</article>
      {sources.length > 0 && <details className="sources" open={sources.length < 6}><summary>{/\]\(https?:/.test(text) ? tr`${sources.length} more ${sources.length === 1 ? tr`page` : tr`pages`} they used` : sources.length === 1 ? tr`1 source` : tr`${sources.length} sources`}</summary>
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
  if (!gaps.length) return filled ? <p className="soft" role="status">{tr`Filled in. The text is complete.`}</p> : null;
  return (
    <details className="parts gaps"><summary><b>{gaps.length === 1 ? tr`1 gap only you can fill` : tr`${gaps.length} gaps only you can fill`}</b><small>{tr`write it once, and it stands everywhere`}</small></summary>
      <form onSubmit={async (e) => { e.preventDefault(); if (await act({ type: "fill", run: run.id, values })) { setValues({}); setFilled(true); } }}>
        {gaps.map((g) => <label key={g} className="field"><span>{g[0].toUpperCase() + g.slice(1)}</span><input type="text" maxLength={500} value={values[g] ?? ""} onChange={(e) => setValues({ ...values, [g]: e.target.value })} /></label>)}
        <div className="row"><button className="btn main" disabled={!Object.values(values).some((v) => v.trim())}>{tr`Fill in the text`}</button><span className="soft">{tr`What you leave empty stays as it is.`}</span></div>
      </form></details>
  );
}

const count = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : "");
/** Everyone whose work is in the report, and what each of them brought. */
export function Team({ run }: { run: Run }) {
  const { c, open } = useOffice();
  const team = teamBehind(c, run);
  if (team.length < 2) return null;
  const led = { planned: tr`Planned the work`, checked: tr`Checked the report`, both: tr`Planned the work and checked the report` };
  const brought = (h: Helper) => (h.run?.id === run.id ? (run.closes ? tr`Put everything together and wrote this report` : tr`Wrote this`) : h.run ? headline(h.run) : led[h.also!]);
  return (
    <section className="behind" aria-label={tr`Who worked on this`}>
      <h3>{tr`${team.length} people worked on this`}</h3>
      <ul>{team.map((h) => {
        const e = c.employees.find((e) => e.id === h.id), looked = [count(h.searches, tr`search`, tr`searches`), count(h.pages, tr`page read`, tr`pages read`)].filter(Boolean).join(", ");
        const inside = <><Face e={e} size={36} /><span><b>{nameOf(c, h.id)}</b><small>{e?.role}</small></span><span>{brought(h)}{h.run && h.also && <small>{led[h.also]}</small>}</span><small>{looked}</small></>;
        return <li key={h.id}>{h.run && h.run.id !== run.id ? <button onClick={() => open(`work/${h.run!.id}`)} title={tr`See what ${nameOf(c, h.id)} did`}>{inside}</button> : <div>{inside}</div>}</li>;
      })}</ul>
    </section>
  );
}

/** Copies what is on the page, without the title on top, which only says what this is. It keeps its form in a document, and is plain text everywhere else. */
function Copy({ from, words }: { /** The id of what gets copied. */ from: string; words: string }) {
  const [state, setState] = useState("");
  const copy = async () => {
    const paper = document.getElementById(from)?.cloneNode(true) as HTMLElement | undefined;
    if (!paper) return;
    const top = paper.querySelector("h2:has(.nr)") && from.startsWith("piece-") ? paper.querySelector("h2") : paper.querySelector(".work > :first-child");
    if (top && /^H[1-3]$/.test(top.tagName) && top.nextElementSibling) top.remove();
    // Buttons and numbers are only for the screen.
    for (const x of paper.querySelectorAll(".takes, .answer, .nr")) x.remove();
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
      setState(tr`Copied`);
    } catch { setState(tr`The browser didn’t allow copying`); }
    setTimeout(() => setState(""), 3000);
  };
  return <button className="btn iconed" aria-label={state || words} onClick={copy}><Icon name={state === "Copied" ? "check" : "copy"} /> <span role="status">{state || words}</span></button>;
}

/** What to do with finished work. The app can't post or send it anywhere, so these are the ways out. */
export const Take = ({ run }: { run: Run }) => (workOf(run).text ? <><Copy from={`paper-${run.id}`} words={tr`Copy the text`} /><EmailMe run={run} /><ToBlog run={run} /></> : null);
