// Small pieces shared by every screen.
import { language, region, tr } from "../../shared/language.ts";
import { useEffect, useRef, type ReactNode } from "react";
import Markdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { withTables } from "../../shared/report.ts";
import { VisualView } from "./visuals.tsx";
import { ChartView } from "./charts.tsx";
import { costOf, siteOf, type Autonomy, type Company, type Employee, type Run } from "../../shared/model.ts";

const SHAPE: Record<string, string> = {
  bubble: "M14 8h36a10 10 0 0 1 10 10v22a10 10 0 0 1-10 10H32L18 61V50h-4A10 10 0 0 1 4 40V18A10 10 0 0 1 14 8z",
  round: "M32 5a27 27 0 1 1 0 54a27 27 0 1 1 0-54z",
  star: "M32 3l8 11 13-3-1 14 11 7-11 7 1 14-13-3-8 11-8-11-13 3 1-14L1 32l11-7-1-14 13 3z",
  box: "M8 18L18 7h28l10 11v36a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4z",
  hex: "M32 3l25 14v30L32 61 7 47V17z",
  heart: "M32 58C10 44 4 32 4 21A14 14 0 0 1 32 16 14 14 0 0 1 60 21C60 32 54 44 32 58z",
};
const ICONS = {
  save: "M12 4v11M7 11l5 5 5-5M5 20h14",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5",
  pencil: "M4 20l1-5L16 4l4 4L9 19z",
  data: "M4 6c0-4 16-4 16 0s-16 4-16 0v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0",
  chart: "M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4", person: "M9 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8M2 21c0-4 3-6 7-6s7 2 7 6M19 8v6M16 11h6",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M5 11v1a7 7 0 0 0 14 0v-1M12 19v3",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  stop: "M7 7h10v10H7z", mail: "M3 6h18v13H3zM3 7l9 7 9-7",
  right: "M9 6l6 6-6 6", compass: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M15.5 8.5l-2 5-5 2 2-5z", flag: "M6 21V4h12l-3 4.5 3 4.5H6",
  people: "M9 5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7M2.5 20c0-3.5 3-5.5 6.500-5.500s6.500 2 6.500 5.500M16 5.300a3.500 3.500 0 0 1 0 6.400M18 14.800c2.200.7 3.500 2.500 3.500 5.200", one: "M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8M5 20.500c0-3.500 3-5.500 7-5.500s7 2 7 5.500",
  down: "M6 9l6 6 6-6", check: "M5 12l5 5L19 7", plus: "M12 5v14M5 12h14", clock: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3 2",
};
export const Icon = ({ name, size = 18 }: { name: keyof typeof ICONS; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[name]} /></svg>
);
export const colorOf = (e?: { color: string }) => `var(--${/^(green|coral|blue|violet|yellow|pink)$/.test(e?.color ?? "") ? e!.color : "blue"})`;

export function Face({ e, size = 40, working }: { e?: { color: string; shape: string }; size?: number; working?: boolean }) {
  const shape = SHAPE[e?.shape ?? "box"] ? e?.shape ?? "box" : "box";
  const y = shape === "box" ? 35 : 30;
  return (
    <svg className={`face ${working ? "working" : ""}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path d={SHAPE[shape]} fill={colorOf(e)} />
      {shape === "box" && <path d="M8 18h48" stroke="#151517" strokeWidth="3" />}
      <g fill="#151517" className="eyes"><circle cx="24" cy={y} r="4" /><circle cx="40" cy={y} r="4" /></g>
    </svg>
  );
}
export const You = ({ size = 40 }: { size?: number }) => <span className="you" style={{ width: size, height: size, fontSize: size * 0.28 }}>{tr`You`}</span>;
export const Who = ({ c, id, size }: { c: Company; id: string; size?: number }) =>
  id === "you" ? <You size={size} /> : <Face e={c.employees.find((e) => e.id === id)} size={size} />;

export const nameOf = (c: Company, id?: string) => (id === "you" ? tr`You` : c.employees.find((e) => e.id === id)?.name ?? tr`A former employee`);
/** What a piece of work cost. On the person's ChatGPT plan, that is no money. */
export const price = (r: Run) => (r.onPlan && !costOf(r) ? tr`on your ChatGPT plan` : usd(costOf(r)));
export const usd = (n: number) => (n > 0 && n < 0.01 ? tr`under US$0.01` : tr`US$${n.toLocaleString(language(), { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })}`);
export const when = (c: Company, iso: string) =>
  new Date(iso).toLocaleString(region(), { timeZone: c.timezone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export const LEVELS: Record<Autonomy, [name: string, meaning: string]> = {
  auto: [tr`Agent does it all`, tr`It works alone. The result arrives in your inbox to read.`],
  review: [tr`Asks when it matters`, tr`Reports arrive in your inbox to read. Anything to publish, send or act on waits for your yes.`],
  always: [tr`Always asks you`, tr`The agent does the work, then waits for your yes every time.`],
  prepare: [tr`Agent prepares, you finish`, tr`The agent gathers what you need. You do the final part.`],
  human: [tr`Only you`, tr`No agent works on it. It goes straight to your inbox.`],
};

export const site = siteOf;
/** Only real web addresses become links. */
export const Link = ({ url }: { url: string }) => (/^https?:\/\//.test(url) ? <a href={url} target="_blank" rel="noreferrer">{site(url)}</a> : <>{url}</>);

// Made once, so a picture in the text isn't loaded again each time something else changes.
const PARTS: Components = {
  // An address without words is shown as the name of its site.
  a: ({ node, children, ...p }) => <a {...p} target="_blank" rel="noreferrer" title={p.href && siteOf(p.href)} className={String(children).length < 60 ? "cite" : undefined}>{/^(https?:|www\.)/.test(String(children)) && p.href ? siteOf(p.href) : children}</a>,
  // Only pictures made here are shown. An image from the web could tell its owner that you opened it.
  img: ({ src }) => (typeof src === "string" && src.startsWith("visual:") ? <VisualView id={src.slice(7)} /> : null),
  table: ({ node, ...p }) => <div className="scroll"><table {...p} /></div>,
  pre: ({ node, children, ...p }) => { const code = node?.children[0]; return code?.type === "element" && String(code.properties.className).includes("language-chart") && code.children[0]?.type === "text" ? <ChartView code={code.children[0].value} /> : <pre {...p}>{children}</pre>; },
};
export const Text = ({ children }: { children: string }) => (
  <div className="work">
    <Markdown remarkPlugins={[remarkGfm]} urlTransform={(url) => (/^visual:[\w-]+$/.test(url) ? url : defaultUrlTransform(url))} components={PARTS}>{withTables(children, "good charts")}</Markdown>
  </div>
);

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean | "full" }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide === "full" ? "full" : wide ? "wide" : ""} aria-label={title} onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); onClose(); }}
      onMouseDown={(e) => { if (e.target === ref.current && !ref.current?.querySelector("textarea,input")) onClose(); }}>
      <div className="inside">
        <header><h2>{title}</h2><button className="x" onClick={onClose} aria-label={tr`Close`}>×</button></header>
        {children}
      </div>
    </dialog>
  );
}

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string, string?][]; onChange: (v: T) => void }) {
  return (
    <fieldset className="choice"><legend>{label}</legend>
      {options.map(([v, name, hint]) => (
        <label key={v} className={v === value ? "on" : ""}>
          <input type="radio" checked={v === value} onChange={() => onChange(v)} name={label} />
          <span><b>{name}</b>{hint && <small>{hint}</small>}</span>
        </label>
      ))}
    </fieldset>
  );
}
export const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="field"><span>{label}</span>{hint && <small>{hint}</small>}{children}</label>
);
export const team = (c: { employees: Employee[] }, ids: "everyone" | string[]) =>
  ids === "everyone" ? tr`Everyone` : ids.map((i) => c.employees.find((e) => e.id === i)?.name).filter(Boolean).join(", ") || tr`Nobody`;

const daysAs = (weekday: "long" | "short") => Array.from({ length: 7 }, (_, n) => new Date(Date.UTC(2023, 0, 1 + n)).toLocaleDateString(language(), { weekday, timeZone: "UTC" }));
/** Beginning with Sunday. */
export const DAY_NAMES = daysAs("long"), SHORT_DAYS = daysAs("short").map((d) => d.replace(/\.$/, ""));
