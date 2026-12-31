// What the team already looks into, in one short line for each piece of work. An employee reads it before starting, so nobody pays for the same search twice.
// The lines come from what the app keeps anyway, so they cost no extra AI call.
import { clock, leaders, needs, partsOf, rootOf, type Company, type Run } from "../shared/model.ts";
import { isPrivate, toolsOf } from "../shared/connections.ts";

const LINES = 12, DAYS_BACK = 2;
const cut = (s: string, n: number) => { const one = s.replace(/\s+/g, " ").trim(); return one.length > n ? `${one.slice(0, n)}…` : one; };
const busy = (r: Run) => ["next", "working", "waiting"].includes(r.status);

/** The private tools behind a piece of work: its own, and those of the plan's lines it builds on. */
function readFor(c: Company, r: Run): string[] {
  const lines = c.plans.find((p) => p.id === r.trigger.plan)?.lines ?? [];
  const wanted = needs(lines.find((x) => x.id === r.trigger.line));
  const earlier = lines.filter((l) => wanted.includes(l.id)).map((l) => c.runs.find((x) => x.id === l.run && x.id !== r.id));
  return [...toolsOf(r), ...earlier.flatMap((x) => (x ? toolsOf(x) : []))];
}
/** What was read in a private tool is only for who reads the same tool. Leaders put private results together, so their own work isn't listed at all. */
const maySee = (c: Company, reader: Run, r: Run) => !leaders(c).includes(r.employee) && readFor(c, r).every((t) => toolsOf(reader).includes(t));

function lineOf(c: Company, reader: Run, r: Run) {
  const who = r.employee === reader.employee ? "You" : c.employees.find((e) => e.id === r.employee)?.name ?? "A former colleague";
  const { day, time } = clock(c.timezone, new Date(r.finishedAt ?? r.startedAt ?? r.createdAt));
  const state = r.status === "next" ? "starts soon" : r.status === "working" ? "working on it now" : `${day} ${time}${r.status === "failed" || r.status === "stopped" ? ", didn't finish" : ""}`;
  const did = r.activity.filter((a) => !a.who);
  const plan = did.find((a) => a.kind === "step")?.text;
  const searched = [...new Set(did.filter((a) => a.kind === "search" || a.kind === "data").map((a) => cut(a.text, 70)))].slice(0, 4);
  const text = r.covered && !busy(r) ? r.covered : [plan, searched.length ? `Looked up: ${searched.join("; ")}` : ""].filter(Boolean).join(" ");
  // Who has the web can open a page directly, which is cheaper than finding it again.
  const pages = !busy(r) && !reader.offline && !toolsOf(reader).length ? (r.sources ?? []).slice(0, 2).map((s) => s.url).filter((u) => u.length < 200) : [];
  return `${who}, ${state}, "${cut(r.title, 80)}"${text ? `: ${cut(text, 260)}` : ""}${pages.length ? ` Pages: ${pages.join(" ")}` : ""}`;
}

/** The same request comes first, then the latest. */
export function coveredFor(c: Company, run: Run, now = new Date()): string[] {
  const root = rootOf(c, run).id;
  const mine = new Set([...partsOf(c, run).map((r) => r.id), ...(run.trigger.plan ? c.runs.filter((r) => rootOf(c, r).trigger.plan === run.trigger.plan).map((r) => r.id) : [])]);
  const known = c.runs.filter((r) => r.kind === "job" && r.id !== run.id && r.id !== root && r.id !== run.trigger.back && r.autonomy !== "human" && maySee(c, run, r)
    && (busy(r) || ((r.covered || r.activity.some((a) => ["step", "search", "data"].includes(a.kind))) && +now - Date.parse(r.finishedAt ?? r.createdAt) < DAYS_BACK * 86_400_000)));
  return [...known.filter((r) => mine.has(r.id)), ...known.filter((r) => !mine.has(r.id) && busy(r)), ...known.filter((r) => !mine.has(r.id) && !busy(r))].slice(0, LINES).map((r) => lineOf(c, run, r));
}
/** Only what is going on this minute, for when somebody finished planning. Others may have planned at the same time. */
export const coveredNow = (c: Company, run: Run) => c.runs.filter((r) => r.kind === "job" && r.id !== run.id && r.status === "working" && r.employee !== run.employee && r.activity.length && maySee(c, run, r)).slice(0, 6).map((r) => lineOf(c, run, r));

const wordsOf = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\d]{4,}/gu) ?? []);
/** Reports the person got before, for whoever writes or plans the next one. Those about the same question come whole, because what one of them forgets is lost for the next. The others only show what they were about. */
export function reportsBefore(c: Company, asked: string, by: (r: Run) => boolean, now = Date.now()): string {
  const all = c.runs.filter((r) => r.closes && r.status === "done" && r.result && !isPrivate(r) && by(r) && now - Date.parse(r.createdAt) < 60 * 86_400_000).slice(0, 3);
  const about = (r: Run) => `${r.title} ${c.plans.find((p) => p.id === r.trigger.plan)?.goal ?? ""}`;
  const mine = wordsOf(asked);
  const same = all.filter((r) => { const old = wordsOf(about(r)), both = [...old].filter((w) => mine.has(w)).length; return both > 0 && both / Math.min(old.size, mine.size) >= 0.5; });
  const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}\n[cut here]` : s);
  return all.length ? `Reports the person got before:\n${all.map((r) => `“${r.title}”, ${clock(c.timezone, new Date(r.finishedAt ?? r.createdAt)).day}:\n${short(r.result!, same.includes(r) ? 24_000 : 1200)}`).join("\n\n")}` : "";
}
/** The same, for one piece of work. A new version of a report starts from that report, so it needs no others. */
export const beforeIt = (c: Company, run: Run) => !run.closes || c.plans.find((p) => p.id === run.trigger.plan)?.about ? "" : reportsBefore(c, `${run.title} ${c.plans.find((p) => p.id === run.trigger.plan)?.goal ?? ""}`, (r) => r.id !== run.id && (r.employee === run.employee || leaders(c).includes(run.employee)));
