// The finished work, the way the person reads it and takes it along: the text, a way to copy it, and its sources apart.
import { useState } from "react";
import { siteOf, workOf, type Run } from "../../shared/model.ts";
import { EmailMe } from "./email.tsx";
import { Icon, Text } from "./parts.tsx";

export function Paper({ run }: { run: Run }) {
  const { text, sources } = workOf(run);
  if (!text) return null;
  return (
    <div className="result">
      <article className="paper" id={`paper-${run.id}`}><Text>{text}</Text></article>
      {sources.length > 0 && <details className="sources" open={sources.length < 6}><summary>{sources.length === 1 ? "1 source" : `${sources.length} sources`}</summary>
        <ul>{sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.title || siteOf(s.url)}</a>{s.title && !s.title.includes(siteOf(s.url)) && <small>{siteOf(s.url)}</small>}</li>)}</ul></details>}
    </div>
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
export const Take = ({ run }: { run: Run }) => (workOf(run).text ? <><Copy run={run} /><EmailMe run={run} /></> : null);
